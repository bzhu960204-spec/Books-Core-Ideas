package com.bookscoreideas.web;

import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;

import static com.bookscoreideas.web.MobileSyncGuard.Result.LOCKED;
import static com.bookscoreideas.web.MobileSyncGuard.Result.OK;
import static com.bookscoreideas.web.MobileSyncGuard.Result.WRONG;
import static org.assertj.core.api.Assertions.assertThat;

class MobileSyncGuardTest {

    private static final class TestClock extends Clock {
        Instant now = Instant.parse("2026-12-29T00:00:00Z");

        @Override public ZoneOffset getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(java.time.ZoneId zone) { return this; }
        @Override public Instant instant() { return now; }
    }

    @Test
    void acceptsTheCodeAsTypedOnAPhone() {
        MobileSyncGuard guard = new MobileSyncGuard(8090, "ABCDE-FGHJK", new TestClock());

        assertThat(guard.check("abcde fghjk")).isEqualTo(OK);
        assertThat(guard.check("ABCDEFGHJK")).isEqualTo(OK);
        assertThat(guard.check("ABCDEFGHJ")).isEqualTo(WRONG);
        assertThat(guard.check(null)).isEqualTo(WRONG);
        assertThat(guard.displayToken()).isEqualTo("ABCDE-FGHJK");
    }

    @Test
    void locksOutAfterRepeatedWrongCodesEvenForTheRightOne() {
        TestClock clock = new TestClock();
        MobileSyncGuard guard = new MobileSyncGuard(8090, "ABCDEFGHJK", clock);

        for (int i = 0; i < MobileSyncGuard.MAX_FAILURES; i++) assertThat(guard.check("guess" + i)).isEqualTo(WRONG);
        assertThat(guard.check("ABCDEFGHJK")).isEqualTo(LOCKED);

        clock.now = clock.now.plus(MobileSyncGuard.LOCKOUT);
        assertThat(guard.check("ABCDEFGHJK")).isEqualTo(OK);
    }

    @Test
    void aCorrectCodeResetsTheFailureCount() {
        MobileSyncGuard guard = new MobileSyncGuard(8090, "ABCDEFGHJK", new TestClock());

        for (int i = 0; i < MobileSyncGuard.MAX_FAILURES - 1; i++) guard.check("guess");
        assertThat(guard.check("ABCDEFGHJK")).isEqualTo(OK);
        assertThat(guard.check("guess")).isEqualTo(WRONG);
        assertThat(guard.check("ABCDEFGHJK")).isEqualTo(OK);
    }

    @Test
    void generatesAReadableRandomCodeWhenNoneIsConfigured() {
        String a = new MobileSyncGuard(8090, "", new TestClock()).displayToken();
        String b = new MobileSyncGuard(8090, null, new TestClock()).displayToken();

        assertThat(a).matches("[A-HJKMNP-Z2-9]{5}-[A-HJKMNP-Z2-9]{5}");
        assertThat(a).isNotEqualTo(b);
    }
}
