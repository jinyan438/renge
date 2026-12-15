package com.renge.agentlab;

import org.junit.Test;

import static org.junit.Assert.*;

public class PhoneScreenTest {
    private final PhoneScreen screen = new PhoneScreen("clock", 2, 0, 1080, 2340, 10);

    @Test public void nodeCentersAndScreenshotCoordinatesUseOneGrid() {
        assertEquals(665, screen.width);
        assertEquals(1440, screen.height);
        assertEquals(540, screen.deviceX(screen.x(540)), 1);
        assertEquals(1170, screen.deviceY(screen.y(1170)), 1);
        assertEquals(664, screen.x(1080));
        assertEquals(0, screen.y(-1));
        PhoneScreen small = new PhoneScreen("clock", 2, 1, 800, 480, 10);
        assertEquals(799, small.deviceX(799), 0);
    }

    @Test public void coordinatesMustBeInRangeAndNumeric() {
        for (Object invalid : new Object[]{null, "100", -1, 0.5, 665, Double.NaN, Double.POSITIVE_INFINITY}) {
            assertThrows(IllegalArgumentException.class, () -> screen.deviceX(invalid));
        }
        assertThrows(IllegalArgumentException.class, () -> screen.deviceY(1440));
    }

    @Test public void staleCoordinatesAreRejected() {
        assertTrue(screen.matches(new PhoneScreen("clock", 2, 0, 1080, 2340, 500)));
        assertFalse(screen.matches(new PhoneScreen("other", 2, 0, 1080, 2340, 500)));
        assertFalse(screen.matches(new PhoneScreen("clock", 3, 0, 1080, 2340, 500)));
        assertFalse(screen.matches(new PhoneScreen("clock", 2, 2, 1080, 2340, 500)));
        assertFalse(screen.matches(new PhoneScreen("clock", 2, 0, 720, 1440, 500)));
        assertFalse(screen.matches(new PhoneScreen("clock", 2, 0, 1080, 2340, 60011)));
    }
}
