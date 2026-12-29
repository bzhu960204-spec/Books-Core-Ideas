package com.bookscoreideas.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;

import java.time.LocalDateTime;

/**
 * Deletes for good the passages that have been in "recently deleted" for more than
 * {@link MarkService#TRASH_DAYS} days: right after startup, then once a day
 * (two-way-marks-sync.md §5.3).
 */
@Configuration
@EnableScheduling
public class MarkTrashPurge {

    private static final Logger log = LoggerFactory.getLogger(MarkTrashPurge.class);
    private static final long DAY_MS = 24L * 60 * 60 * 1000;

    private final MarkService markService;

    public MarkTrashPurge(MarkService markService) {
        this.markService = markService;
    }

    @Scheduled(initialDelay = 0, fixedDelay = DAY_MS)
    public void purge() {
        try {
            int purged = markService.purgeTrash(LocalDateTime.now());
            if (purged > 0) log.info("Deleted {} passages from \"recently deleted\" after {} days", purged,
                    MarkService.TRASH_DAYS);
        } catch (RuntimeException e) {
            log.warn("Could not clean up \"recently deleted\" passages", e);
        }
    }
}
