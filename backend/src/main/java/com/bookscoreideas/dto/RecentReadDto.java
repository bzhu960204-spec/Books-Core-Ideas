package com.bookscoreideas.dto;

import java.time.LocalDateTime;

/** A book's most recently read chapter, for "continue reading" across the library. */
public record RecentReadDto(
        Long bookId,
        String bookTitle,
        String bookAuthor,
        String bookCoverUrl,
        Long chapterId,
        String chapterTitle,
        Double scrollRatio,
        String updatedAt) {

    public static RecentReadDto of(Long bookId, String bookTitle, String bookAuthor, String bookCoverUrl,
                                   Long chapterId, String chapterTitle, Double scrollRatio,
                                   LocalDateTime updatedAt) {
        return new RecentReadDto(bookId, bookTitle, bookAuthor != null ? bookAuthor : "", bookCoverUrl,
                chapterId, chapterTitle, scrollRatio, updatedAt != null ? updatedAt.toString() : "");
    }
}
