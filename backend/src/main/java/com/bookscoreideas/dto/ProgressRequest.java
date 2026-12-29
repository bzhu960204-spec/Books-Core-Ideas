package com.bookscoreideas.dto;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotNull;

/** Body of PUT /api/chapters/{id}/progress: the position in the explanation reader. */
public record ProgressRequest(
        @NotNull @DecimalMin("0") @DecimalMax("1") Double scrollRatio) {
}
