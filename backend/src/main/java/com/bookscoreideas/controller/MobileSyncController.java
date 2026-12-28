package com.bookscoreideas.controller;

import com.bookscoreideas.config.MobileSyncConfig;
import com.bookscoreideas.repository.BookRepository;
import com.bookscoreideas.service.MigrationService;
import com.bookscoreideas.web.MobileSyncGuard;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

import java.time.LocalDate;
import java.util.List;

/**
 * Read-only endpoints for the phone app (doc/mobile-app/plan.md §6). On the mobile sync port
 * MobileSyncFilter admits only ping and export, with the pairing code; {@code info} is for
 * this machine (the main port) and shows what to enter on the phone.
 */
@RestController
@RequestMapping("/api/mobile-sync")
public class MobileSyncController {

    public record PingDto(String app, int formatVersion, long books) {}

    public record InfoDto(boolean enabled, int port, String pairingCode, List<String> addresses) {}

    private final MigrationService migrationService;
    private final BookRepository bookRepository;
    private final MobileSyncGuard guard;

    public MobileSyncController(MigrationService migrationService, BookRepository bookRepository, MobileSyncGuard guard) {
        this.migrationService = migrationService;
        this.bookRepository = bookRepository;
        this.guard = guard;
    }

    @GetMapping("/ping")
    public PingDto ping() {
        return new PingDto("books-core-ideas", MigrationService.FORMAT_VERSION, bookRepository.count());
    }

    /** Every book, as the migration ZIP (doc/migration-feature.md §4). */
    @GetMapping("/export")
    public ResponseEntity<StreamingResponseBody> export() {
        StreamingResponseBody body = out -> migrationService.exportBooks(null, out);
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION,
                        "attachment; filename=\"books-export-" + LocalDate.now() + ".zip\"")
                .contentType(new MediaType("application", "zip"))
                .body(body);
    }

    @GetMapping("/info")
    public InfoDto info() {
        if (!guard.enabled()) return new InfoDto(false, 0, null, List.of());
        return new InfoDto(true, guard.port(), guard.displayToken(), MobileSyncConfig.lanAddresses());
    }
}
