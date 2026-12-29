package com.bookscoreideas.entity;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.*;
import java.time.LocalDateTime;

// Where the reader is in a chapter's explanation, saved automatically while they read.
// One per chapter (the unique constraint), overwritten on every save. Only real reading
// is saved (the client decides), so a book's row with the latest updatedAt is where to
// continue, and the next ones are its recent reads.
@Entity
@Table(name = "reading_progress",
        uniqueConstraints = @UniqueConstraint(name = "uk_reading_progress_chapter", columnNames = {"chapter_id"}))
public class ReadingProgress {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(optional = false, fetch = FetchType.LAZY)
    @JoinColumn(name = "book_id", nullable = false)
    @JsonIgnore
    private Book book;

    @OneToOne(optional = false, fetch = FetchType.LAZY)
    @JoinColumn(name = "chapter_id", nullable = false, unique = true)
    @JsonIgnore
    private Chapter chapter;

    // 0..1 through the explanation, like a bookmark's.
    @Column(nullable = false)
    private Double scrollRatio;

    @Column(nullable = false)
    private LocalDateTime updatedAt;

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public Book getBook() { return book; }
    public void setBook(Book book) { this.book = book; }
    public Chapter getChapter() { return chapter; }
    public void setChapter(Chapter chapter) { this.chapter = chapter; }
    public Double getScrollRatio() { return scrollRatio; }
    public void setScrollRatio(Double scrollRatio) { this.scrollRatio = scrollRatio; }
    public LocalDateTime getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(LocalDateTime updatedAt) { this.updatedAt = updatedAt; }
}
