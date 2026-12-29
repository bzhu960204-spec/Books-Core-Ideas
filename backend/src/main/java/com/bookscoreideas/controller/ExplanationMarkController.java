package com.bookscoreideas.controller;

import com.bookscoreideas.dto.MarkAnchorsRequest;
import com.bookscoreideas.dto.MarkDto;
import com.bookscoreideas.dto.MarkNoteRequest;
import com.bookscoreideas.dto.MarkRequest;
import com.bookscoreideas.dto.MarkTrashDto;
import com.bookscoreideas.service.MarkService;
import com.bookscoreideas.web.Responses;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api")
public class ExplanationMarkController {

    private final MarkService markService;

    public ExplanationMarkController(MarkService markService) {
        this.markService = markService;
    }

    @PostMapping("/chapters/{chapterId}/marks")
    public ResponseEntity<MarkDto> create(@PathVariable Long chapterId, @Valid @RequestBody MarkRequest body) {
        var mark = new MarkService.NewMark(body.quote(), body.prefix(), body.suffix(),
                body.startOffset(), body.endOffset(), body.note());
        return Responses.created(markService.create(chapterId, mark), "Chapter", chapterId);
    }

    @GetMapping("/marks")
    public List<MarkDto> list(@RequestParam(required = false) Long bookId,
                              @RequestParam(required = false) String q) {
        return markService.list(bookId, q);
    }

    @GetMapping("/books/{bookId}/marks")
    public List<MarkDto> listByBook(@PathVariable Long bookId) {
        return markService.listByBook(bookId);
    }

    @GetMapping("/chapters/{chapterId}/marks")
    public List<MarkDto> listByChapter(@PathVariable Long chapterId) {
        return markService.listByChapter(chapterId);
    }

    @PutMapping("/chapters/{chapterId}/marks/anchors")
    public ResponseEntity<List<MarkDto>> updateAnchors(@PathVariable Long chapterId,
                                                       @Valid @RequestBody MarkAnchorsRequest body) {
        var updates = body.marks().stream()
                .map(e -> new MarkService.AnchorUpdate(e.id(), e.quote(), e.prefix(), e.suffix(),
                        e.startOffset(), e.endOffset(), Boolean.TRUE.equals(e.orphaned())))
                .toList();
        return Responses.ok(markService.updateAnchors(chapterId, updates), "Chapter", chapterId);
    }

    @PatchMapping("/marks/{id}")
    public ResponseEntity<MarkDto> updateNote(@PathVariable Long id,
                                              @RequestBody(required = false) MarkNoteRequest body) {
        return Responses.ok(markService.updateNote(id, body != null ? body.note() : null), "Mark", id);
    }

    @DeleteMapping("/marks/{id}")
    public ResponseEntity<Void> delete(@PathVariable Long id, @RequestParam(defaultValue = "false") boolean permanent) {
        // permanent: from "recently deleted"; otherwise a listed passage (deleted for good, as always).
        return Responses.deleted(permanent ? markService.deleteFromTrash(id) : markService.delete(id), "Mark", id);
    }

    // ------------------------------------------------ "recently deleted" (two-way-marks-sync.md §5.3)

    @GetMapping("/marks/trash")
    public List<MarkTrashDto> trash() {
        return markService.listTrash();
    }

    @PostMapping("/marks/{id}/restore")
    public ResponseEntity<MarkDto> restore(@PathVariable Long id) {
        return Responses.ok(markService.restore(id), "Deleted mark", id);
    }

    @DeleteMapping("/marks/trash")
    public ResponseEntity<Void> emptyTrash() {
        markService.emptyTrash();
        return ResponseEntity.noContent().build();
    }
}
