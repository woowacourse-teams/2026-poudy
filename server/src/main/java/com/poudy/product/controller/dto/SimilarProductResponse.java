package com.poudy.product.controller.dto;

import com.poudy.brand.controller.dto.BrandResponse;
import com.poudy.product.domain.Product;
import com.poudy.product.domain.ProductSimilarities;
import com.poudy.product.domain.ProductVariant;
import com.poudy.product.domain.SimilarProduct;
import com.poudy.product.domain.UnitPrice;
import com.poudy.product.domain.UnitPriceComparison;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotNull;
import java.math.BigDecimal;
import java.util.List;

public record SimilarProductResponse(
    @NotNull @Schema(description = "대상 제품 ID", example = "101") Long id,
    @NotNull @Schema(description = "대상 제품명") String name,
    @NotNull BrandResponse brand,
    @NotNull @Schema(description = "제품 표식, 없으면 빈 배열") List<MarkResponse> marks,
    @NotNull String imageUrl,
    @Schema(nullable = true, requiredMode = Schema.RequiredMode.REQUIRED, example = "18000") Long price,
    @NotNull @Schema(example = "200") BigDecimal volumeValue,
    @NotNull @Schema(example = "ml") String volumeUnit,
    @Schema(nullable = true, requiredMode = Schema.RequiredMode.REQUIRED, example = "-2000") Long priceDifference,
    @DecimalMin("0") @DecimalMax("3") @Schema(nullable = true, requiredMode = Schema.RequiredMode.REQUIRED, example = "2.5", multipleOf = 0.5) Double moistureLevel,
    @DecimalMin("0") @DecimalMax("3") @Schema(nullable = true, requiredMode = Schema.RequiredMode.REQUIRED, example = "1", multipleOf = 0.5) Double oilLevel,
    @NotNull @Schema(description = "유사도 계산에 사용된 대상 구성품 ID", example = "473") Long partId,
    @Schema(description = "대상 구성품이 그 제품의 기본(첫 번째) 구성품인지 여부", requiredMode = Schema.RequiredMode.NOT_REQUIRED) Boolean defaultPart,
    @NotNull @Schema(description = "대상 구성품에 빠른 제외 성분군 6종 중 하나라도 포함되어 있는지") Boolean containsExcludedIngredient,
    @Schema(description = "대표 옵션의 단위당 가격. 정수 반올림, 용량 0이면 null", nullable = true, requiredMode = Schema.RequiredMode.NOT_REQUIRED, example = "460") BigDecimal unitPrice,
    @Schema(description = "기준 단위 가격 대비 차이 비율(%). 음수는 저렴, 소수 둘째 자리 반올림. 비교 불가나 기준 가격 0이면 null", nullable = true, requiredMode = Schema.RequiredMode.NOT_REQUIRED, example = "-54") BigDecimal unitPriceDifferencePercent,
    @Schema(description = "반올림 전 단위 가격 비교. 단위가 다르거나 용량 0이면 UNAVAILABLE", requiredMode = Schema.RequiredMode.NOT_REQUIRED) UnitPriceComparison unitPriceComparison,
    @NotNull @Schema(description = "기준 구성품과 대상 구성품에 함께 든 성분군. 글리세린·빠른 제외 6종·주의 성분군(코드가 _CAUTION 으로 끝남)은 빼고, 기준 제품과 같은 카테고리에서 그 성분군을 가진 제품 수가 적은 순서로 최대 2개. 없으면 빈 배열") List<SharedIngredientGroupResponse> sharedIngredientGroups) {
    public static SimilarProductResponse from(SimilarProduct item, ProductSimilarities similarities) {
        Product source = similarities.source();
        Product product = item.product();
        ProductVariant variant = product.representativeVariant();
        UnitPrice unitPrice = item.unitPrice();
        UnitPrice base = source.unitPrice();
        return new SimilarProductResponse(
            product.id(),
            product.name(),
            BrandResponse.from(product.brand()),
            MarkResponse.forList(product.marks()),
            product.imageUrl(),
            variant.price(),
            variant.volumeValue(),
            variant.volumeUnit(),
            product.priceDifferenceFrom(source),
            product.moistureLevel(),
            product.oilLevel(),
            item.partId(),
            item.isDefaultPart(),
            similarities.containsExcludedIngredient(item),
            unitPrice.roundedAmount(),
            unitPrice.differencePercentFrom(base),
            unitPrice.comparisonWith(base),
            SharedIngredientGroupResponse.listOf(similarities.sharedIngredientGroupsFor(item))
        );
    }
}
