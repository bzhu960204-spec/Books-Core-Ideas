package com.bookscoreideas.controller;

import com.bookscoreideas.config.MobileSyncConfig;
import com.bookscoreideas.dto.MarkSyncDtos;
import com.bookscoreideas.repository.BookRepository;
import com.bookscoreideas.service.BookArchiveBuilder;
import com.bookscoreideas.service.MarkSyncService;
import com.bookscoreideas.service.MigrationService;
import com.bookscoreideas.service.UsbBridgeService;
import com.bookscoreideas.web.MobileSyncGuard;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * Endpoints for the phone app (doc/mobile-app/plan.md §6). On the mobile sync port
 * MobileSyncFilter admits only ping, books, export and marks, with the pairing code; {@code info} is for
 * this machine (the main port) and shows what to enter on the phone. {@code marks} is the only
 * write: it adds, edits and soft-deletes saved passages, nothing else.
 */
@RestController
@RequestMapping("/api/mobile-sync")
public class MobileSyncController {

    public record PingDto(String app, int formatVersion, long books) {}

    /** A book the phone can choose to sync; collectionPaths as in the archive's book.json. */
    public record SyncBookDto(long id, String title, String author, List<List<String>> collectionPaths) {}

    /**
     * What the phone needs, for this machine's Phone Sync page: {@code network} is false when the
     * sync port answers the USB cable only; {@code pairingUrl} is the QR code's content.
     */
    public record InfoDto(boolean enabled, int port, String pairingCode, List<String> addresses,
                          boolean network, String pairingUrl, UsbBridgeService.UsbStatus usb) {}

    private final MigrationService migrationService;
    private final BookRepository bookRepository;
    private final BookArchiveBuilder archiveBuilder;
    private final MobileSyncGuard guard;
    private final MarkSyncService markSyncService;
    private final UsbBridgeService usbBridge;
    private final boolean network;

    public MobileSyncController(MigrationService migrationService, BookRepository bookRepository,
                                BookArchiveBuilder archiveBuilder, MobileSyncGuard guard,
                                MarkSyncService markSyncService, UsbBridgeService usbBridge,
                                @Value("${app.mobile-sync.address:0.0.0.0}") String syncAddress) {
        this.migrationService = migrationService;
        this.bookRepository = bookRepository;
        this.archiveBuilder = archiveBuilder;
        this.guard = guard;
        this.markSyncService = markSyncService;
        this.usbBridge = usbBridge;
        this.network = MobileSyncConfig.onNetwork(syncAddress);
    }

    @GetMapping("/ping")
    public PingDto ping() {
        return new PingDto("books-core-ideas", MigrationService.FORMAT_VERSION, bookRepository.count());
    }

    /** Every book's identity, for choosing what to sync. */
    @GetMapping("/books")
    public List<SyncBookDto> books() {
        Map<Long, List<List<String>>> paths = archiveBuilder.collectionPathsByBook();
        return bookRepository.findAll().stream()
                .map(b -> new SyncBookDto(b.getId(), b.getTitle(), b.getAuthor(),
                        paths.getOrDefault(b.getId(), List.of())))
                .toList();
    }

    /**
     * The migration ZIP (doc/migration-feature.md §4) of the books in {@code ids}, or of every
     * book without it. Unknown IDs are skipped; an empty or all-unknown list is a 400 rather
     * than silently exporting everything.
     */
    @GetMapping("/export")
    public ResponseEntity<StreamingResponseBody> export(@RequestParam(required = false) List<Long> ids) {
        List<Long> bookIds = null;
        if (ids != null) {
            bookIds = ids.stream().filter(Objects::nonNull).distinct().toList();
            if (bookIds.isEmpty() || bookRepository.findAllById(bookIds).isEmpty()) {
                throw new IllegalArgumentException("None of the requested books exist");
            }
        }
        List<Long> selected = bookIds;
        StreamingResponseBody body = out -> migrationService.exportBooks(selected, out);
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION,
                        "attachment; filename=\"books-export-" + LocalDate.now() + ".zip\"")
                .contentType(new MediaType("application", "zip"))
                .body(body);
    }

    @GetMapping("/info")
    public InfoDto info() {
        if (!guard.enabled()) return new InfoDto(false, 0, null, List.of(), false, null, usbBridge.status());
        List<String> addresses = network ? MobileSyncConfig.lanAddresses() : List.of();
        return new InfoDto(true, guard.port(), guard.displayToken(), addresses, network,
                MobileSyncConfig.pairingUrl(addresses, guard.port(), guard.displayToken()), usbBridge.status());
    }

    /**
     * The phone's edits to saved passages (two-way-marks-sync.md §5.1): one result per edit,
     * in order; only a malformed request as a whole is a 400.
     */
    @PostMapping("/marks")
    public MarkSyncDtos.Response marks(@RequestBody MarkSyncDtos.Request body) {
        if (body == null || body.edits() == null) throw new IllegalArgumentException("edits is required");
        if (body.edits().size() > MarkSyncService.MAX_EDITS) {
            throw new IllegalArgumentException("At most " + MarkSyncService.MAX_EDITS + " edits per request");
        }
        return new MarkSyncDtos.Response(markSyncService.sync(body.edits()));
    }
}
