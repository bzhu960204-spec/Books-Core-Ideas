package com.bookscoreideas.repository;

import com.bookscoreideas.entity.ReadingProgress;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

public interface ReadingProgressRepository extends JpaRepository<ReadingProgress, Long> {

    Optional<ReadingProgress> findByChapterId(Long chapterId);

    /** Columns of a progress row, read without loading the chapter or book. */
    interface ProgressRow {
        Long getChapterId();
        Long getBookId();
        Double getScrollRatio();
        LocalDateTime getUpdatedAt();
    }

    /** Most recently read first. */
    @Query("""
            SELECT p.chapter.id AS chapterId, p.book.id AS bookId, p.scrollRatio AS scrollRatio,
                   p.updatedAt AS updatedAt
            FROM ReadingProgress p
            WHERE p.book.id = :bookId
            ORDER BY p.updatedAt DESC, p.id DESC
            """)
    List<ProgressRow> findRowsByBookId(@Param("bookId") Long bookId);

    /** Columns for "continue reading" across books. */
    interface RecentRow {
        Long getBookId();
        String getBookTitle();
        String getBookAuthor();
        String getBookCoverUrl();
        Long getChapterId();
        String getChapterTitle();
        Double getScrollRatio();
        LocalDateTime getUpdatedAt();
    }

    /**
     * Each book's most recently read chapter, most recent book first. Ties on a book's
     * latest time (e.g. rows seeded by V16) can give a book more than one row.
     */
    @Query("""
            SELECT bk.id AS bookId, bk.title AS bookTitle, bk.author AS bookAuthor, bk.coverUrl AS bookCoverUrl,
                   c.id AS chapterId, c.title AS chapterTitle, p.scrollRatio AS scrollRatio, p.updatedAt AS updatedAt
            FROM ReadingProgress p JOIN p.chapter c JOIN p.book bk
            WHERE p.updatedAt = (SELECT MAX(p2.updatedAt) FROM ReadingProgress p2 WHERE p2.book = bk)
            ORDER BY p.updatedAt DESC, p.id DESC
            """)
    List<RecentRow> findLatestPerBook();
}
