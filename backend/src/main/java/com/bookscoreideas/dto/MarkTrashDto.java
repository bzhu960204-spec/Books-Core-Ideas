package com.bookscoreideas.dto;

/**
 * A passage in "recently deleted": deleted on the phone, kept here for
 * {@code MarkService.TRASH_DAYS} days so it can be restored (two-way-marks-sync.md §5.3).
 */
public record MarkTrashDto(
        Long id,
        Long bookId,
        String bookTitle,
        String bookAuthor,
        Long chapterId,
        String chapterTitle,
        String quote,
        String note,
        String source,
        String deletedBy,
        String deletedAt) {
}
