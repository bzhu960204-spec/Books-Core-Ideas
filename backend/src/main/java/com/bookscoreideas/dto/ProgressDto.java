package com.bookscoreideas.dto;

import java.time.LocalDateTime;

/** Where the reader is in a chapter's explanation (0..1) and when they last read it. */
public record ProgressDto(
        Long chapterId,
        Long bookId,
        Double scrollRatio,
        String updatedAt) {

    public static ProgressDto of(Long chapterId, Long bookId, Double scrollRatio, LocalDateTime updatedAt) {
        return new ProgressDto(chapterId, bookId, scrollRatio, updatedAt != null ? updatedAt.toString() : "");
    }
}
