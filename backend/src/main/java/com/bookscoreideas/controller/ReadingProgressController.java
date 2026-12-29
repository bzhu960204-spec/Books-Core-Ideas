package com.bookscoreideas.controller;

import com.bookscoreideas.dto.ProgressDto;
import com.bookscoreideas.dto.ProgressRequest;
import com.bookscoreideas.dto.RecentReadDto;
import com.bookscoreideas.service.ReadingProgressService;
import com.bookscoreideas.web.Responses;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api")
public class ReadingProgressController {

    static final int MAX_RECENT = 20;

    private final ReadingProgressService progressService;

    public ReadingProgressController(ReadingProgressService progressService) {
        this.progressService = progressService;
    }

    /** Upsert: 200 whether or not the chapter had progress before. */
    @PutMapping("/chapters/{chapterId}/progress")
    public ResponseEntity<ProgressDto> save(@PathVariable Long chapterId, @Valid @RequestBody ProgressRequest body) {
        return Responses.ok(progressService.save(chapterId, body.scrollRatio()), "Chapter", chapterId);
    }

    @GetMapping("/progress/recent")
    public List<RecentReadDto> recent(@RequestParam(defaultValue = "3") int limit) {
        return progressService.recent(Math.max(1, Math.min(limit, MAX_RECENT)));
    }
}
