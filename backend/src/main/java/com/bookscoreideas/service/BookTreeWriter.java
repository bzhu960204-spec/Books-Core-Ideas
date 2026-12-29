package com.bookscoreideas.service;

import com.bookscoreideas.dto.SkippedFile;
import com.bookscoreideas.dto.migration.BookmarkArchiveDto;
import com.bookscoreideas.dto.migration.ChapterArchiveDto;
import com.bookscoreideas.dto.migration.ImageArchiveDto;
import com.bookscoreideas.dto.migration.MarkArchiveDto;
import com.bookscoreideas.dto.migration.PartArchiveDto;
import com.bookscoreideas.entity.Book;
import com.bookscoreideas.entity.Chapter;
import com.bookscoreideas.entity.ChapterExplanation;
import com.bookscoreideas.entity.ChapterFavorite;
import com.bookscoreideas.entity.ChapterImage;
import com.bookscoreideas.entity.ExplanationMark;
import com.bookscoreideas.entity.Part;
import com.bookscoreideas.entity.ReadingBookmark;
import com.bookscoreideas.entity.ReadingProgress;
import com.bookscoreideas.repository.ChapterExplanationRepository;
import com.bookscoreideas.repository.ChapterFavoriteRepository;
import com.bookscoreideas.repository.ChapterImageRepository;
import com.bookscoreideas.repository.ChapterRepository;
import com.bookscoreideas.repository.ExplanationMarkRepository;
import com.bookscoreideas.repository.PartRepository;
import com.bookscoreideas.repository.ReadingBookmarkRepository;
import com.bookscoreideas.repository.ReadingProgressRepository;
import org.springframework.stereotype.Component;

import java.io.BufferedInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * Writes parts, chapters and everything a chapter owns under a book, from archive
 * snapshots. The one place that creates these rows for imports: the ZIP migration
 * ({@link MigrationImporter}) and the JSON import ({@link JsonImportService}) both use
 * it (BE-06). Callers provide the transaction.
 */
@Component
public class BookTreeWriter {

    private final PartRepository partRepository;
    private final ChapterRepository chapterRepository;
    private final ChapterExplanationRepository explanationRepository;
    private final ChapterImageRepository imageRepository;
    private final ReadingBookmarkRepository bookmarkRepository;
    private final ExplanationMarkRepository markRepository;
    private final ChapterFavoriteRepository favoriteRepository;
    private final ReadingProgressRepository progressRepository;
    private final ChapterImageStorage storage;

    public BookTreeWriter(PartRepository partRepository, ChapterRepository chapterRepository,
                          ChapterExplanationRepository explanationRepository, ChapterImageRepository imageRepository,
                          ReadingBookmarkRepository bookmarkRepository, ExplanationMarkRepository markRepository,
                          ChapterFavoriteRepository favoriteRepository, ReadingProgressRepository progressRepository,
                          ChapterImageStorage storage) {
        this.partRepository = partRepository;
        this.chapterRepository = chapterRepository;
        this.explanationRepository = explanationRepository;
        this.imageRepository = imageRepository;
        this.bookmarkRepository = bookmarkRepository;
        this.markRepository = markRepository;
        this.favoriteRepository = favoriteRepository;
        this.progressRepository = progressRepository;
        this.storage = storage;
    }

    /** The part itself; its chapters are written with {@link #writeChapter}. */
    public Part writePart(Book book, PartArchiveDto dto) {
        Part part = new Part();
        part.setTitle(dto.title());
        part.setOrderIndex(dto.orderIndex());
        part.setSummary(dto.summary());
        part.setBook(book);
        return partRepository.save(part);
    }

    /** The image files of an archive, opened by the name the archive's book.json gives them. */
    @FunctionalInterface
    public interface ImageSource {
        ImageSource NONE = filename -> Optional.empty();

        /** @return empty if the archive has no such file */
        Optional<InputStream> open(String filename) throws IOException;
    }

    /**
     * A chapter (in {@code part}, or ungrouped when null) with its
     * explanation, bookmarks, reading progress, marks, favorite and images.
     * The archive may come from someone else (SEC-04): an image is imported only if its
     * bytes are a supported {@link ImageType}, which also decides the stored name and type;
     * every other image goes to {@code skippedImages}.
     * Image files are streamed to disk here, inside the caller's transaction, and deleted
     * again if it rolls back (BE-07). A file that cannot be read or written fails the
     * chapter, and so the caller's transaction, with an {@link UncheckedIOException}.
     * @param storedImages receives the stored name of every image file written
     */
    public Chapter writeChapter(Book book, Part part, ChapterArchiveDto dto, ImageSource images,
                                List<String> storedImages, List<SkippedFile> skippedImages) {
        Chapter chapter = new Chapter();
        chapter.setTitle(dto.title());
        chapter.setOrderIndex(dto.orderIndex());
        chapter.setSummary(dto.summary());
        chapter.setBook(book);
        if (part != null) chapter.setPart(part);
        chapter = chapterRepository.save(chapter);

        if (dto.explanation() != null && dto.explanation().content() != null
                && !dto.explanation().content().isBlank()) {
            ChapterExplanation explanation = new ChapterExplanation();
            explanation.setChapter(chapter);
            explanation.setContent(dto.explanation().content());
            explanation.setUpdatedAt(parseDateTime(dto.explanation().updatedAt()));
            explanationRepository.save(explanation);
        }

        if (dto.bookmarks() != null) {
            for (BookmarkArchiveDto bmDto : dto.bookmarks()) {
                ReadingBookmark bookmark = new ReadingBookmark();
                bookmark.setBook(book);
                bookmark.setChapter(chapter);
                bookmark.setScrollRatio(bmDto.scrollRatio());
                bookmark.setExcerpt(fitExcerpt(bmDto.excerpt()));
                bookmark.setNote(bmDto.note());
                bookmark.setCreatedAt(parseDateTime(bmDto.createdAt()));
                bookmarkRepository.save(bookmark);
            }
        }

        if (dto.progress() != null && dto.progress().scrollRatio() != null) {
            ReadingProgress progress = new ReadingProgress();
            progress.setBook(book);
            progress.setChapter(chapter);
            progress.setScrollRatio(Math.max(0, Math.min(1, dto.progress().scrollRatio())));
            LocalDateTime updatedAt = parseDateTime(dto.progress().updatedAt());
            progress.setUpdatedAt(updatedAt != null ? updatedAt : LocalDateTime.now().truncatedTo(ChronoUnit.MICROS));
            progressRepository.save(progress);
        }

        if (dto.marks() != null) {
            for (MarkArchiveDto markDto : dto.marks()) {
                ExplanationMark mark = new ExplanationMark();
                mark.setBook(book);
                mark.setChapter(chapter);
                mark.setQuote(markDto.quote());
                mark.setPrefix(markDto.prefix());
                mark.setSuffix(markDto.suffix());
                mark.setStartOffset(markDto.startOffset());
                mark.setEndOffset(markDto.endOffset());
                mark.setNote(markDto.note());
                mark.setCreatedAt(parseDateTime(markDto.createdAt()));
                mark.setUpdatedAt(parseDateTime(markDto.updatedAt()));
                // Keep the archive's uid unless it is malformed or already taken (e.g. the book
                // is imported a second time); a new one is generated on insert otherwise.
                String uid = normalizeUid(markDto.uid());
                if (uid != null && !markRepository.existsByUid(uid)) mark.setUid(uid);
                markRepository.save(mark);
            }
        }

        if (dto.favorite() != null) {
            ChapterFavorite favorite = new ChapterFavorite();
            favorite.setBook(book);
            favorite.setChapter(chapter);
            favorite.setNote(dto.favorite().note());
            favorite.setCreatedAt(parseDateTime(dto.favorite().createdAt()));
            favoriteRepository.save(favorite);
        }

        if (dto.images() != null) {
            int idx = 1;
            for (ImageArchiveDto imgDto : dto.images()) {
                String name = imgDto.originalName() != null ? imgDto.originalName() : imgDto.filename();
                Optional<StoredFile> stored;
                try {
                    stored = storeImage(imgDto.filename(), name, images, skippedImages);
                } catch (IOException e) {
                    throw new UncheckedIOException("Could not import image " + name + ": " + e.getMessage(), e);
                }
                if (stored.isEmpty()) continue;
                ChapterImage image = new ChapterImage();
                image.setFilename(stored.get().filename());
                image.setOriginalName(ChapterImage.fitOriginalName(imgDto.originalName()));
                image.setContentType(stored.get().type().contentType());
                image.setOrderIndex(imgDto.orderIndex() != null ? imgDto.orderIndex() : idx);
                image.setChapter(chapter);
                imageRepository.save(image);
                storedImages.add(stored.get().filename());
                idx++;
            }
        }
        return chapter;
    }

    private record StoredFile(String filename, ImageType type) {
    }

    /** Streams the archive's file to disk if it is a supported image; otherwise adds it to {@code skipped}. */
    private Optional<StoredFile> storeImage(String archiveName, String name, ImageSource images,
                                            List<SkippedFile> skipped) throws IOException {
        Optional<InputStream> source = archiveName != null ? images.open(archiveName) : Optional.empty();
        if (source.isEmpty()) {
            skipped.add(new SkippedFile(name, SkippedFile.MISSING));
            return Optional.empty();
        }
        try (InputStream in = new BufferedInputStream(source.get())) {
            in.mark(ImageType.HEADER_LENGTH);
            byte[] header = in.readNBytes(ImageType.HEADER_LENGTH);
            in.reset();
            Optional<ImageType> type = ImageType.detect(header);
            if (type.isEmpty()) {
                skipped.add(new SkippedFile(name, header.length == 0 ? SkippedFile.EMPTY : SkippedFile.NOT_AN_IMAGE));
                return Optional.empty();
            }
            String filename = UUID.randomUUID() + type.get().extension();
            // Registered before writing, so a half-written file goes too when the failure rolls back.
            storage.deleteIfRolledBack(filename);
            if (!storage.store(filename, in)) throw new IOException("invalid file name " + filename);
            return Optional.of(new StoredFile(filename, type.get()));
        }
    }

    /** The uid in canonical (lower-case) form, or null if it is not a UUID. */
    static String normalizeUid(String value) {
        if (value == null || value.length() != 36) return null;
        try {
            return UUID.fromString(value).toString();
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    /** A bookmark excerpt cut to fit its column (archives may come from elsewhere); blank is none. */
    static String fitExcerpt(String value) {
        if (value == null || value.isBlank()) return null;
        return value.length() > EXCERPT_MAX ? value.substring(0, EXCERPT_MAX) : value;
    }

    private static final int EXCERPT_MAX = 200;

    static LocalDate parseDate(String value) {
        if (value == null || value.isBlank()) return null;
        try {
            return LocalDate.parse(value);
        } catch (Exception e) {
            return null;
        }
    }

    // Unparseable or missing timestamps fall back to "now" (set by the entity on insert).
    // A day without a time (review and explanation dates before DB-06) is the start of that day.
    static LocalDateTime parseDateTime(String value) {
        if (value == null || value.isBlank()) return null;
        try {
            return LocalDateTime.parse(value);
        } catch (Exception e) {
            LocalDate day = parseDate(value);
            return day != null ? day.atStartOfDay() : null;
        }
    }
}
