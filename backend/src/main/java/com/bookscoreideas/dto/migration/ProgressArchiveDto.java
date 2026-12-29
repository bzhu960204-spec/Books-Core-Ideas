package com.bookscoreideas.dto.migration;

// Where the reader was in the chapter's explanation (format v2, optional: null when the
// chapter was never read, and in older archives). updatedAt: ISO date-time; it decides
// which chapter "continue reading" opens, so it is kept as is.
public record ProgressArchiveDto(
        Double scrollRatio,
        String updatedAt
) {}
