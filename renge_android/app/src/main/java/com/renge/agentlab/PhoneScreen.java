package com.renge.agentlab;

/** A gesture must refer to the same window and pixel grid as the last observation. */
final class PhoneScreen {
    final String app;
    final int window, rotation, deviceWidth, deviceHeight, width, height;
    final long observedAt;

    PhoneScreen(String app, int window, int rotation, int deviceWidth, int deviceHeight, long now) {
        if (deviceWidth <= 0 || deviceHeight <= 0) throw new IllegalArgumentException("无法读取屏幕尺寸");
        this.app = app;
        this.window = window;
        this.rotation = rotation;
        this.deviceWidth = deviceWidth;
        this.deviceHeight = deviceHeight;
        this.observedAt = now;
        double scale = Math.min(1, 1440.0 / Math.max(deviceWidth, deviceHeight));
        width = Math.max(1, (int) Math.round(deviceWidth * scale));
        height = Math.max(1, (int) Math.round(deviceHeight * scale));
    }

    boolean matches(PhoneScreen current) {
        return current.observedAt - observedAt <= 60_000 && app.equals(current.app)
                && window == current.window && rotation == current.rotation
                && deviceWidth == current.deviceWidth && deviceHeight == current.deviceHeight;
    }

    static int integer(Object value, int min, int max, String key) {
        if (value instanceof Number) {
            double n = ((Number) value).doubleValue();
            if (n >= min && n <= max && n == Math.rint(n)) return (int) n;
        }
        throw new IllegalArgumentException(key + " 必须是 " + min + " 到 " + max + " 的整数");
    }

    float deviceX(Object x) {
        return integer(x, 0, width - 1, "x") * (float) deviceWidth / width;
    }

    float deviceY(Object y) {
        return integer(y, 0, height - 1, "y") * (float) deviceHeight / height;
    }

    int x(int pixel) {
        return Math.min(width - 1, Math.max(0, Math.round(pixel * (float) width / deviceWidth)));
    }

    int y(int pixel) {
        return Math.min(height - 1, Math.max(0, Math.round(pixel * (float) height / deviceHeight)));
    }
}
