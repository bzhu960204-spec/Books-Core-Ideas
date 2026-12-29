package com.bookscoreideas.repository;

import com.bookscoreideas.entity.ExplanationMark;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface ExplanationMarkRepository extends JpaRepository<ExplanationMark, Long> {

    // Rows with deletedAt set are in "recently deleted" (two-way-marks-sync.md): every
    // query below except the uid lookups leaves them out.

    void deleteByChapterId(Long chapterId);

    /** In creation order (migration export: re-imported rows keep their relative order). */
    List<ExplanationMark> findByChapterIdAndDeletedAtIsNullOrderByIdAsc(Long chapterId);

    Optional<ExplanationMark> findByIdAndDeletedAtIsNull(Long id);

    /** Including soft-deleted rows. */
    Optional<ExplanationMark> findByUid(String uid);

    /** Including soft-deleted rows. */
    boolean existsByUid(String uid);

    /** Columns for listing saved passages, joined in one query instead of loading entities per row. */
    interface MarkRow {
        Long getId();
        Long getBookId();
        String getBookTitle();
        String getBookAuthor();
        Long getChapterId();
        String getChapterTitle();
        Integer getChapterOrderIndex();
        Integer getPartOrderIndex();
        String getQuote();
        String getPrefix();
        String getSuffix();
        Integer getStartOffset();
        Integer getEndOffset();
        String getNote();
        boolean getOrphaned();
        boolean getAnchorStale();
        String getSource();
        LocalDateTime getCreatedAt();
        LocalDateTime getUpdatedAt();
    }

    String MARK_ROW_SELECT = """
            SELECT m.id AS id, bk.id AS bookId, bk.title AS bookTitle, bk.author AS bookAuthor,
                   c.id AS chapterId, c.title AS chapterTitle, c.orderIndex AS chapterOrderIndex,
                   p.orderIndex AS partOrderIndex,
                   m.quote AS quote, m.prefix AS prefix, m.suffix AS suffix,
                   m.startOffset AS startOffset, m.endOffset AS endOffset, m.note AS note,
                   m.orphaned AS orphaned, m.anchorStale AS anchorStale, m.source AS source,
                   m.createdAt AS createdAt, m.updatedAt AS updatedAt
            FROM ExplanationMark m JOIN m.chapter c JOIN m.book bk LEFT JOIN c.part p
            """;

    @Query(MARK_ROW_SELECT + "WHERE m.deletedAt IS NULL AND bk.id = :bookId "
            + "ORDER BY c.orderIndex ASC, m.startOffset ASC, m.id ASC")
    List<MarkRow> findRowsByBookId(@Param("bookId") Long bookId);

    @Query(MARK_ROW_SELECT + "WHERE m.deletedAt IS NULL AND c.id = :chapterId ORDER BY m.startOffset ASC, m.id ASC")
    List<MarkRow> findRowsByChapterId(@Param("chapterId") Long chapterId);

    /**
     * Newest first; all books when {@code bookId} is null. {@code q} matches the quote, the note,
     * the chapter title and the book title and author (case-insensitive).
     */
    @Query(MARK_ROW_SELECT + """
            WHERE m.deletedAt IS NULL
            AND (:bookId IS NULL OR bk.id = :bookId)
            AND (:q IS NULL OR :q = '' OR
                 LOWER(CAST(m.quote AS String)) LIKE LOWER(CONCAT('%', CAST(:q AS String), '%')) OR
                 LOWER(COALESCE(m.note, '')) LIKE LOWER(CONCAT('%', CAST(:q AS String), '%')) OR
                 LOWER(c.title) LIKE LOWER(CONCAT('%', CAST(:q AS String), '%')) OR
                 LOWER(bk.title) LIKE LOWER(CONCAT('%', CAST(:q AS String), '%')) OR
                 LOWER(COALESCE(bk.author, '')) LIKE LOWER(CONCAT('%', CAST(:q AS String), '%')))
            ORDER BY m.createdAt DESC, m.id DESC
            """)
    List<MarkRow> findRows(@Param("bookId") Long bookId, @Param("q") String q);

    /** Rows of [bookId, markCount]; books without saved passages are absent. */
    @Query("SELECT m.book.id, COUNT(m) FROM ExplanationMark m "
            + "WHERE m.deletedAt IS NULL AND m.book.id IN :bookIds GROUP BY m.book.id")
    List<Object[]> countByBookIds(@Param("bookIds") Collection<Long> bookIds);

    long countByBookIdAndDeletedAtIsNull(Long bookId);

    // ------------------------------------------------ "recently deleted" (soft-deleted by the phone)

    Optional<ExplanationMark> findByIdAndDeletedAtIsNotNull(Long id);

    interface TrashRow {
        Long getId();
        Long getBookId();
        String getBookTitle();
        String getBookAuthor();
        Long getChapterId();
        String getChapterTitle();
        String getQuote();
        String getNote();
        String getSource();
        String getDeletedBy();
        LocalDateTime getDeletedAt();
    }

    /** Most recently deleted first. */
    @Query("""
            SELECT m.id AS id, bk.id AS bookId, bk.title AS bookTitle, bk.author AS bookAuthor,
                   c.id AS chapterId, c.title AS chapterTitle, m.quote AS quote, m.note AS note,
                   m.source AS source, m.deletedBy AS deletedBy, m.deletedAt AS deletedAt
            FROM ExplanationMark m JOIN m.chapter c JOIN m.book bk
            WHERE m.deletedAt IS NOT NULL
            ORDER BY m.deletedAt DESC, m.id DESC
            """)
    List<TrashRow> findTrashRows();

    /** Permanently deletes soft-deleted rows deleted before {@code cutoff}. */
    @Modifying
    @Query("DELETE FROM ExplanationMark m WHERE m.deletedAt IS NOT NULL AND m.deletedAt < :cutoff")
    int deleteTrashDeletedBefore(@Param("cutoff") LocalDateTime cutoff);

    /** Permanently deletes every soft-deleted row. */
    @Modifying
    @Query("DELETE FROM ExplanationMark m WHERE m.deletedAt IS NOT NULL")
    int deleteAllTrash();
}