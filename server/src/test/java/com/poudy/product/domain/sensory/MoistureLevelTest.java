package com.poudy.product.domain.sensory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

@DisplayName("수분감 단계")
public class MoistureLevelTest {

    @ParameterizedTest
    @CsvSource({"0,0", "0.4,0", "0.5,1", "1.4,1", "1.5,2", "2.3,2", "2.4,2", "2.5,3", "3,3"})
    @DisplayName("0부터 3까지의 값을 가장 가까운 정수 단계로 반올림한다")
    public void roundsToNearestLevel(double value, double expected) {
        assertThat(new MoistureLevel(value).value()).isEqualTo(expected);
    }

    @ParameterizedTest
    @ValueSource(doubles = {-0.01, 3.01})
    @DisplayName("0부터 3까지가 아닌 단계는 거부한다")
    public void rejectsLevelOutOfRange(double value) {
        assertThatThrownBy(() -> new MoistureLevel(value))
            .isInstanceOf(IllegalArgumentException.class)
            .hasMessage("수분감 단계는 0부터 3까지여야 합니다.");
    }
}
