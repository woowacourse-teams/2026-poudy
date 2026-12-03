package com.poudy.sitemap.controller;

import static org.assertj.core.api.Assertions.assertThat;

import com.poudy.sitemap.repository.SitemapRepository;
import java.time.LocalDateTime;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;

@SpringBootTest
@Transactional
@DisplayName("연관 콘텐츠 변경의 수정일 전파")
class RelatedContentUpdateTest {

    private static final LocalDateTime OLD = LocalDateTime.of(2026, 1, 1, 0, 0);

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private SitemapRepository sitemapRepository;

    @BeforeEach
    void resetHistory() {
        jdbc.update("update ingredient set updated_at = ?", OLD);
        jdbc.update("update product set updated_at = ?, preview_updated_at = ?", OLD, OLD);
        jdbc.update("update brand set updated_at = ?", OLD);
        jdbc.update("update category set updated_at = ?", OLD);
        jdbc.update("update curation set updated_at = ?", OLD);
    }

    @Test
    @DisplayName("용량 옵션 가격만 바뀌어도 제품과 목록 집계의 기준일이 갱신된다")
    void variantPriceTouchesProduct() {
        jdbc.update("update product_variant set price = price + 1 where product_id = 1");

        assertThat(updatedAt("product", 1)).isAfter(OLD);
        assertThat(jdbc.queryForObject("""
            select greatest(b.updated_at, max(p.preview_updated_at)) from brand b
            left join product p on p.brand_id = b.id where b.id = 1 group by b.id
            """, LocalDateTime.class)).isAfter(OLD);
        assertThat(updatedAt("product", 15)).isEqualTo(OLD);
    }

    @Test
    @DisplayName("미리보기 제품의 가격·이름 변경은 성분 사이트맵 수정일에 반영하고 성분 행은 재갱신하지 않는다")
    void productPreviewChangesAffectIngredientSitemap() {
        jdbc.update("update product_variant set price = price + 1 where product_id = 15");
        assertIngredientPreviewUpdate();
        resetHistory();
        jdbc.update("update product set product_name = product_name || ' 변경' where id = 15");
        assertIngredientPreviewUpdate();
    }

    private void assertIngredientPreviewUpdate() {
        assertThat(updatedAt("ingredient", 9)).isEqualTo(OLD);
        assertThat(sitemapRepository.findUsedIngredientUpdates())
            .filteredOn(update -> update.id() == 9L)
            .singleElement().satisfies(update -> assertThat(update.updatedAt().toLocalDateTime()).isAfter(OLD));
        assertThat(updatedAt("ingredient", 2)).isEqualTo(OLD);
    }

    @Test
    @DisplayName("출처 추가와 삭제는 성분 및 그 성분을 사용하는 제품에 반영된다")
    void sourceInsertAndDeleteTouchIngredientAndProducts() {
        Long id = jdbc.queryForObject("""
            insert into ingredient_source(ingredient_id, type, content)
            values (9, 'INFO', '수정일 전파 검증 자료') returning id
            """, Long.class);
        assertThat(updatedAt("ingredient", 9)).isAfter(OLD);
        Long productId = jdbc.queryForObject("""
            select pc.product_id from product_component pc join product_ingredient pi on pi.component_id = pc.id
            where pi.ingredient_id = 9 limit 1
            """, Long.class);
        assertThat(updatedAt("product", productId)).isAfter(OLD);

        resetHistory();
        jdbc.update("delete from ingredient_source where id = ?", id);
        assertThat(updatedAt("ingredient", 9)).isAfter(OLD);
        assertThat(updatedAt("product", productId)).isAfter(OLD);
    }

    @Test
    @DisplayName("구성품의 유수분·제조업체·제조국 변경은 그 제품만 갱신하고 성분과 성분을 공유하는 제품은 갱신하지 않는다")
    void componentSensoryAndManufacturingTouchOnlyProduct() {
        jdbc.update("""
            update product_component set moisture_level = 1, oil_level = 1, manufacturing_country = 'KR'
            where product_id = 1
            """);
        assertThat(updatedAt("product", 1)).isAfter(OLD);
        assertThat(updatedAt("ingredient", 4815)).isEqualTo(OLD);
        assertThat(updatedAt("product", 7)).isEqualTo(OLD);

        jdbc.update("update product_component set name = '1제' where product_id = 1");
        assertThat(updatedAt("ingredient", 4815)).isAfter(OLD);
    }

    @Test
    @DisplayName("성분 연결 추가·삭제는 그 제품과 성분만 갱신하고 같은 성분이 든 다른 제품과 목록은 갱신하지 않는다")
    void ingredientLinkTouchesOnlyItsProductAndIngredient() {
        Long ingredientId = jdbc.queryForObject(
            """
                select pi.ingredient_id from product_ingredient pi join product_component pc on pc.id = pi.component_id
                where pc.product_id <> 1 and pi.ingredient_id not in (
                    select pi1.ingredient_id from product_ingredient pi1 join product_component pc1 on pc1.id = pi1.component_id
                    where pc1.product_id = 1)
                order by pi.ingredient_id limit 1
                """,
            Long.class
        );
        Long otherProductId = jdbc.queryForObject("""
            select pc.product_id from product_ingredient pi join product_component pc on pc.id = pi.component_id
            where pi.ingredient_id = ? and pc.product_id <> 1 limit 1
            """, Long.class, ingredientId);
        Long componentId = jdbc.queryForObject(
            "select id from product_component where product_id = 1 order by display_order limit 1",
            Long.class
        );

        jdbc.update("""
            insert into product_ingredient(component_id, ingredient_id, display_order)
            values (?, ?, (select coalesce(max(display_order), 0) + 1 from product_ingredient where component_id = ?))
            """, componentId, ingredientId, componentId);
        assertLinkChangeScope(ingredientId, otherProductId);

        resetHistory();
        jdbc.update(
            "delete from product_ingredient where component_id = ? and ingredient_id = ?",
            componentId,
            ingredientId
        );
        assertLinkChangeScope(ingredientId, otherProductId);
    }

    private void assertLinkChangeScope(long ingredientId, long otherProductId) {
        assertThat(updatedAt("product", 1)).isAfter(OLD);
        assertThat(updatedAt("ingredient", ingredientId)).isAfter(OLD);
        assertThat(updatedAt("product", otherProductId)).isEqualTo(OLD);
        assertThat(previewUpdatedAt(1)).isEqualTo(OLD);
        assertThat(updatedAt("brand", 1)).isEqualTo(OLD);
    }

    @Test
    @DisplayName("유사 제품 관계 변경은 그 제품만 갱신하고 추천 대상과 그 제품을 추천하는 페이지는 갱신하지 않는다")
    void similarityTouchesOnlySourceProduct() {
        jdbc.update("""
            insert into product_similarity(component_id, similar_component_id, similarity_score)
            select source.id, target.id, 0.9 from product_component source, product_component target
            where source.product_id = 15 and target.product_id = 1
            on conflict do nothing
            """);
        resetHistory();
        jdbc.update("""
            insert into product_similarity(component_id, similar_component_id, similarity_score)
            select source.id, target.id, 0.8 from product_component source, product_component target
            where source.product_id = 1 and target.product_id = 7
            on conflict do nothing
            """);
        assertThat(updatedAt("product", 1)).isAfter(OLD);
        assertThat(updatedAt("product", 7)).isEqualTo(OLD);
        assertThat(updatedAt("product", 15)).isEqualTo(OLD);
        assertThat(previewUpdatedAt(1)).isEqualTo(OLD);
    }

    @Test
    @DisplayName("태그 정의 변경도 관련 성분의 수정일에 반영된다")
    void tagDefinitionTouchesIngredients() {
        jdbc.update("update tag set name = name || ' 변경' where code = 'PERFUMING'");
        assertThat(updatedAt("ingredient", 9)).isAfter(OLD);
    }

    @Test
    @DisplayName("실제 값이 같은 재적재나 수정일만의 이력 복원은 다른 콘텐츠를 갱신하지 않는다")
    void noOpDoesNotCreateUpdates() {
        jdbc.update("update ingredient_source set content = content where ingredient_id = 9");
        jdbc.update("update ingredient set updated_at = ? where id = 9", OLD.plusDays(1));
        assertThat(updatedAt("product", 1)).isEqualTo(OLD);
        assertThat(updatedAt("ingredient", 9)).isEqualTo(OLD.plusDays(1));
    }

    @Test
    @DisplayName("브랜드를 옮기면 이전 브랜드와 새 브랜드의 목록도 갱신된다")
    void moveTouchesBothDirectories() {
        jdbc.update("update product set brand_id = 2 where id = 1");
        assertThat(updatedAt("brand", 1)).isAfter(OLD);
        assertThat(updatedAt("brand", 2)).isAfter(OLD);
    }

    @Test
    @DisplayName("큐레이션 본문 변경은 적재자가 수정일을 지정하지 않아도 기록된다")
    void curationContentTouchesOwnTimestamp() {
        jdbc.update("update curation set title = title || ' 변경' where id = 12");
        assertThat(updatedAt("curation", 12)).isAfter(OLD);
    }

    @Test
    @DisplayName("추천 대상의 가격 변경은 추천 페이지에도 반영되며 순환 참조가 있어도 종료된다")
    void targetPriceTouchesRecommendingPageWithoutRecursion() {
        jdbc.update("""
            insert into product_similarity(component_id, similar_component_id, similarity_score)
            select source.id, target.id, 0.9 from product_component source, product_component target
            where (source.product_id = 7 and target.product_id = 1)
               or (source.product_id = 1 and target.product_id = 7)
            on conflict do nothing
            """);
        resetHistory();
        jdbc.update("update product_variant set price = price + 1 where product_id = 1");
        assertThat(updatedAt("product", 1)).isAfter(OLD);
        assertThat(updatedAt("product", 7)).isAfter(OLD);
        assertThat(updatedAt("product", 15)).isEqualTo(OLD);
    }

    @Test
    @DisplayName("한 SQL에서 여러 근거가 바뀌어도 같은 부모 제품은 한 번만 갱신한다")
    void bulkSourcesTouchParentOncePerStatement() {
        Long before = jdbc.queryForObject("""
            select n_tup_upd from pg_stat_xact_user_tables where relid = 'product'::regclass
            """, Long.class);
        int sources = jdbc.update("update ingredient_source set content = content || ' 변경' where ingredient_id = 9");
        assertThat(sources).isGreaterThan(1);
        Long after = jdbc.queryForObject("""
            select n_tup_upd from pg_stat_xact_user_tables where relid = 'product'::regclass
            """, Long.class);
        assertThat(after - before).isEqualTo(1L);
    }

    private LocalDateTime previewUpdatedAt(long productId) {
        return jdbc
            .queryForObject("select preview_updated_at from product where id = ?", LocalDateTime.class, productId);
    }

    private LocalDateTime updatedAt(String table, long id) {
        return jdbc.queryForObject("select updated_at from " + table + " where id = ?", LocalDateTime.class, id);
    }
}
