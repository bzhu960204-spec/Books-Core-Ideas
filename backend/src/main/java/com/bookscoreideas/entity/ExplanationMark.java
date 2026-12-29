package com.bookscoreideas.entity;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.*;
import java.time.LocalDateTime;
import java.util.UUID;

// A passage the reader saved from a chapter's explanation. Stores the selected
// text plus enough context (prefix/suffix and plain-text offsets) to locate it
// again when the explanation is reopened. The explanation content itself is
// never modified.
@Entity
@Table(name = "explanation_marks")
public class ExplanationMark {

    public static final String SOURCE_DESKTOP = "desktop";
    public static final String SOURCE_PHONE = "phone";

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(optional = false, fetch = FetchType.LAZY)
    @JoinColumn(name = "book_id", nullable = false)
    @JsonIgnore
    private Book book;

    @ManyToOne(optional = false, fetch = FetchType.LAZY)
    @JoinColumn(name = "chapter_id", nullable = false)
    @JsonIgnore
    private Chapter chapter;

    @Lob
    @Column(columnDefinition = "CLOB")
    private String quote;

    @Column(length = 200)
    private String prefix;

    @Column(length = 200)
    private String suffix;

    private Integer startOffset;

    private Integer endOffset;

    @Column(length = 10000)
    private String note;

    // True when the explanation was edited so that the quote can no longer be found.
    @Column(nullable = false)
    private boolean orphaned;

    // Permanent id shared with the phone app (two-way-marks-sync.md); generated on insert if unset.
    @Column(nullable = false, unique = true, length = 36)
    private String uid;

    // Set when the phone deleted the passage: it sits in "recently deleted" and is hidden elsewhere.
    private LocalDateTime deletedAt;

    @Column(length = 16)
    private String deletedBy;

    // The anchor was made against another version of the explanation and must be relocated.
    @Column(nullable = false)
    private boolean anchorStale;

    @Column(nullable = false, length = 16)
    private String source = SOURCE_DESKTOP;

    private LocalDateTime createdAt;

    private LocalDateTime updatedAt;

    @PrePersist
    protected void onCreate() {
        if (uid == null) uid = UUID.randomUUID().toString();
        LocalDateTime now = LocalDateTime.now();
        if (createdAt == null) createdAt = now;
        if (updatedAt == null) updatedAt = now;
    }

    @PreUpdate
    protected void onUpdate() {
        updatedAt = LocalDateTime.now();
    }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public Book getBook() { return book; }
    public void setBook(Book book) { this.book = book; }
    public Chapter getChapter() { return chapter; }
    public void setChapter(Chapter chapter) { this.chapter = chapter; }
    public String getQuote() { return quote; }
    public void setQuote(String quote) { this.quote = quote; }
    public String getPrefix() { return prefix; }
    public void setPrefix(String prefix) { this.prefix = prefix; }
    public String getSuffix() { return suffix; }
    public void setSuffix(String suffix) { this.suffix = suffix; }
    public Integer getStartOffset() { return startOffset; }
    public void setStartOffset(Integer startOffset) { this.startOffset = startOffset; }
    public Integer getEndOffset() { return endOffset; }
    public void setEndOffset(Integer endOffset) { this.endOffset = endOffset; }
    public String getNote() { return note; }
    public void setNote(String note) { this.note = note; }
    public boolean isOrphaned() { return orphaned; }
    public void setOrphaned(boolean orphaned) { this.orphaned = orphaned; }
    public String getUid() { return uid; }
    public void setUid(String uid) { this.uid = uid; }
    public LocalDateTime getDeletedAt() { return deletedAt; }
    public void setDeletedAt(LocalDateTime deletedAt) { this.deletedAt = deletedAt; }
    public String getDeletedBy() { return deletedBy; }
    public void setDeletedBy(String deletedBy) { this.deletedBy = deletedBy; }
    public boolean isAnchorStale() { return anchorStale; }
    public void setAnchorStale(boolean anchorStale) { this.anchorStale = anchorStale; }
    public String getSource() { return source; }
    public void setSource(String source) { this.source = source; }
    public LocalDateTime getCreatedAt() { return createdAt; }
    public void setCreatedAt(LocalDateTime createdAt) { this.createdAt = createdAt; }
    public LocalDateTime getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(LocalDateTime updatedAt) { this.updatedAt = updatedAt; }
}
