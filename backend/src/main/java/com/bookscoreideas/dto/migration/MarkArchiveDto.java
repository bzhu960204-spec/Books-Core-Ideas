package com.bookscoreideas.dto.migration;

// A passage saved from the chapter's explanation (format v2). The offsets point into the
// explanation text, which travels in the same chapter entry. Timestamps: ISO date-time.
// uid: the passage's permanent id (two-way-marks-sync.md); optional, absent in older archives.
public record MarkArchiveDto(
        String quote,
        String prefix,
        String suffix,
        Integer startOffset,
        Integer endOffset,
        String note,
        String createdAt,
        String updatedAt,
        String uid
) {}