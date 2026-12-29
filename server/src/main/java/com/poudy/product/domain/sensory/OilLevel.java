package com.poudy.product.domain.sensory;

public final class OilLevel {

    private static final double MINIMUM = 0;
    private static final double MAXIMUM = 3;

    private final double value;

    public OilLevel(double value) {
        if (value < MINIMUM || value > MAXIMUM) {
            throw new IllegalArgumentException("유분감 단계는 0부터 3까지여야 합니다.");
        }
        this.value = Math.round(value);
    }

    public double value() {
        return value;
    }

    @Override
    public boolean equals(Object other) {
        return this == other || other instanceof OilLevel that && value == that.value;
    }

    @Override
    public int hashCode() {
        return Double.hashCode(value);
    }
}
