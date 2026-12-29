package com.bookscoreideas.dto;

import com.bookscoreideas.entity.Book;
import com.bookscoreideas.entity.Chapter;
import com.bookscoreideas.entity.ExplanationMark;
import com.bookscoreideas.entity.Part;

import java.time.LocalDateTime;

/** A passage saved from a chapter explanation, with its locating context. */
public record MarkDto(
        Long id,
        Long bookId,
        String bookTitle,
        String bookAuthor,
        Long chapterId,
        String chapterTitle,
        Integer chapterOrderIndex,
        Integer partOrderIndex,
        String quote,
        String prefix,
        String suffix,
        Integer startOffset,
        Integer endOffset,
        String note,
        boolean orphaned,
        boolean anchorStale,
        String source,
        String createdAt,
        String updatedAt) {

    public static MarkDto from(ExplanationMark mark) {
        Chapter chapter = mark.getChapter();
        Book book = mark.getBook();
        Part part = chapter != null ? chapter.getPart() : null;
        return of(mark.getId(),
                book != null ? book.getId() : null,
                book != null ? book.getTitle() : "",
                book != null ? book.getAuthor() : null,
                chapter != null ? chapter.getId() : null,
                chapter != null ? chapter.getTitle() : "",
                chapter != null ? chapter.getOrderIndex() : null,
                part != null ? part.getOrderIndex() : null,
                mark.getQuote(), mark.getPrefix(), mark.getSuffix(), mark.getStartOffset(), mark.getEndOffset(),
                mark.getNote(), mark.isOrphaned(), mark.isAnchorStale(), mark.getSource(), mark.getCreatedAt(),
                mark.getUpdatedAt());
    }

    /**
     * {@code anchorStale}: the anchor was made on the phone against another version of the
     * explanation; the reader relocates it when the chapter is opened. {@code source}: "desktop" / "phone".
     */
    public static MarkDto of(Long id, Long bookId, String bookTitle, String bookAuthor, Long chapterId,
                             String chapterTitle, Integer chapterOrderIndex, Integer partOrderIndex, String quote,
                             String prefix, String suffix, Integer startOffset, Integer endOffset, String note,
                             boolean orphaned, boolean anchorStale, String source, LocalDateTime createdAt,
                             LocalDateTime updatedAt) {
        return new MarkDto(id, bookId, bookTitle, orEmpty(bookAuthor), chapterId, chapterTitle, chapterOrderIndex,
                partOrderIndex, orEmpty(quote), orEmpty(prefix), orEmpty(suffix), startOffset, endOffset,
                orEmpty(note), orphaned, anchorStale, source != null ? source : ExplanationMark.SOURCE_DESKTOP,
                createdAt != null ? createdAt.toString() : "",
                updatedAt != null ? updatedAt.toString() : "");
    }

    private static String orEmpty(String value) {
        return value != null ? value : "";
    }
}
