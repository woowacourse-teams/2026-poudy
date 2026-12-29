package com.poudy.product.controller;

import static org.hamcrest.Matchers.contains;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.jdbc.Sql;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@SpringBootTest
@AutoConfigureMockMvc
@Transactional(isolation = Isolation.SERIALIZABLE)
@Sql("/db/search-test-data.sql")
@DisplayName("구성품별 제품 유사도 조회")
class ProductSimilarityQueryTest {
    @Autowired
    private MockMvc mockMvc;
    @Autowired
    private JdbcTemplate jdbc;

    @BeforeEach
    void setUp() {
        jdbc.update(
            """
                insert into product_component (id, product_id, display_order, name, moisture_level, oil_level) overriding system value
                select id, id, 0, '1제', 1, 1 from product where id between 90001 and 90008
                """
        );
        jdbc.update(
            """
                insert into product_component (id, product_id, display_order, name, moisture_level, oil_level) overriding system value
                values (91001, 90001, 1, '2제', 1, 1), (91002, 90002, 1, '2제', 1, 1)
                """
        );
    }

    @Test
    @DisplayName("기준·대상 구성품에 함께 든 성분군을 글리세린·빠른 제외·주의 성분군을 빼고 같은 카테고리에서 드문 순서로 2개까지 준다")
    void listsSharedIngredientGroupsRarestFirst() throws Exception {
        prepareSharedIngredientGroups();
        match(90001, 90002, 0.9);
        match(90001, 90003, 0.8);

        mockMvc.perform(get("/api/products/90001/similarities"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.items[*].id", contains(90002, 90003)))
            .andExpect(
                jsonPath("$.items[0].sharedIngredientGroups[*].code", contains("HYALURONIC_ACID", "CERAMIDES"))
            )
            .andExpect(jsonPath("$.items[0].sharedIngredientGroups[0].name").value("히알루론산"))
            .andExpect(jsonPath("$.items[1].sharedIngredientGroups").isEmpty());
    }

    @Test
    @DisplayName("같은 카테고리에서 제품 수가 같은 성분군은 코드 오름차순으로 준다")
    void ordersEquallyCommonSharedIngredientGroupsByCode() throws Exception {
        prepareSharedIngredientGroups();
        jdbc.update(
            "insert into product_ingredient (component_id, ingredient_id, display_order) values (90004, 90003, 1)"
        );
        match(90001, 90002, 0.9);

        mockMvc.perform(get("/api/products/90001/similarities"))
            .andExpect(status().isOk())
            .andExpect(
                jsonPath("$.items[0].sharedIngredientGroups[*].code", contains("CERAMIDES", "HYALURONIC_ACID"))
            );
    }

    @Test
    @DisplayName("겹치는 성분군은 대상 구성품의 성분만 보고 다른 구성품의 성분은 섞지 않는다")
    void sharedIngredientGroupsUseMatchedPartOnly() throws Exception {
        prepareSharedIngredientGroups();
        jdbc.update(
            "insert into product_ingredient (component_id, ingredient_id, display_order) values (91001, 90004, 0), (91002, 90003, 0)"
        );
        match(90001, 90002, 0.7);
        match(91001, 91002, 0.8);

        mockMvc.perform(get("/api/products/90001/similarities").param("partId", "91001"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.items[0].partId").value(91002))
            .andExpect(jsonPath("$.items[0].defaultPart").value(false))
            .andExpect(jsonPath("$.items[0].sharedIngredientGroups").isEmpty());
    }

    @Test
    @DisplayName("25점 경계를 포함하고 미달 결과는 채워 넣지 않는다")
    void appliesInclusiveThreshold() throws Exception {
        match(90001, 90002, 0.25);
        match(90001, 90003, 0.249999);
        mockMvc.perform(get("/api/products/90001/similarities"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.partId").value(90001))
            .andExpect(jsonPath("$.calculated").value(true))
            .andExpect(jsonPath("$.items[*].id", contains(90002)))
            .andExpect(jsonPath("$.items[0].partId").value(90002))
            .andExpect(jsonPath("$.items[0].defaultPart").value(true))
            .andExpect(jsonPath("$.items[0].brand.name").value("검증브랜드"))
            .andExpect(jsonPath("$.items[0].similarityScore").doesNotExist());
    }

    @Test
    @DisplayName("같은 제품의 최고 점수 구성품을 고르고 판매 상태와 자기 제품을 거른 뒤 최대 3개를 반환한다")
    void filtersBeforeLimitAndDeduplicates() throws Exception {
        match(90001, 91001, 1);
        match(90001, 90002, 0.8);
        match(90001, 91002, 0.9);
        match(90001, 90003, 0.95);
        match(90001, 90004, 0.7);
        match(90001, 90005, 0.7);
        match(90001, 90006, 0.6);
        jdbc.update("update product_variant set status = 'discontinued' where product_id = 90003");
        mockMvc.perform(get("/api/products/90001/similarities"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.items[*].id", contains(90002, 90004, 90005)))
            .andExpect(jsonPath("$.items[0].partId").value(91002));
    }

    @Test
    @DisplayName("기본 3개를 유지하고 두 정렬 모두 유사도 상위 10개 밖의 저가 후보를 제외한다")
    void sortsTheSameTopTenCandidates() throws Exception {
        jdbc.update(
            """
                insert into product_component (id, product_id, display_order, name, moisture_level, oil_level) overriding system value
                select id, id, 0, '1제', 1, 1 from product where id between 90009 and 90014
                """
        );
        for (long id = 90002; id <= 90014; id++) {
            match(90001, id, 0.9 - (id - 90002) * 0.01);
        }
        jdbc.update(
            "update product_variant set price = (90020 - product_id) * 100 where product_id between 90002 and 90014"
        );

        mockMvc.perform(get("/api/products/90001/similarities"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.items[*].id", contains(90002, 90003, 90004)));
        mockMvc.perform(get("/api/products/90001/similarities").param("size", "10"))
            .andExpect(status().isOk())
            .andExpect(
                jsonPath(
                    "$.items[*].id",
                    contains(90002, 90003, 90004, 90005, 90006, 90007, 90008, 90009, 90010, 90011)
                )
            );
        mockMvc.perform(get("/api/products/90001/similarities").param("size", "10").param("sort", "UNIT_PRICE_ASC"))
            .andExpect(status().isOk())
            .andExpect(
                jsonPath(
                    "$.items[*].id",
                    contains(90011, 90010, 90009, 90008, 90007, 90006, 90005, 90004, 90003, 90002)
                )
            );
        mockMvc.perform(get("/api/products/90001/similarities").param("size", "1").param("sort", "UNIT_PRICE_ASC"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.items[*].id", contains(90002)));
    }

    @Test
    @DisplayName("정렬은 반올림 전 단가를 사용하고 가격 동점과 비교 불가 후보는 유사도 순서를 유지한다")
    void sortsBeforeRoundingAndKeepsStableTies() throws Exception {
        match(90001, 90002, 0.9);
        match(90001, 90003, 0.8);
        match(90001, 90004, 0.7);
        match(90001, 90005, 0.6);
        match(90001, 90006, 0.5);
        jdbc.update("update product_variant set price = 100001, volume_value = 10000 where product_id = 90002");
        jdbc.update(
            "update product_variant set price = 100000, volume_value = 10000 where product_id in (90003, 90004)"
        );
        jdbc.update("update product_variant set price = 1, volume_unit = 'g' where product_id = 90005");
        jdbc.update("update product_variant set volume_value = 0 where product_id = 90006");

        mockMvc.perform(get("/api/products/90001/similarities").param("size", "10").param("sort", "UNIT_PRICE_ASC"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.items[*].id", contains(90003, 90004, 90002, 90005, 90006)))
            .andExpect(jsonPath("$.items[2].unitPrice").value(10))
            .andExpect(jsonPath("$.items[2].unitPriceComparison").value("MORE_EXPENSIVE"))
            .andExpect(jsonPath("$.items[3].unitPriceComparison").value("UNAVAILABLE"))
            .andExpect(jsonPath("$.items[3].unitPriceDifferencePercent").isEmpty())
            .andExpect(jsonPath("$.items[4].unitPrice").isEmpty());
    }

    @Test
    @DisplayName("단위 가격 비교를 추가해도 기존 총액 차이는 유지하고 기준 가격 0의 비율은 비워 둔다")
    void addsUnitPriceWithoutChangingTotalPriceDifference() throws Exception {
        match(90001, 90002, 0.8);
        jdbc.update(
            "update product_variant set price = 2000, volume_value = 400 where product_id = 90002"
        );

        mockMvc.perform(get("/api/products/90001/similarities"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.items[0].priceDifference").value(1000))
            .andExpect(jsonPath("$.items[0].unitPrice").value(5))
            .andExpect(jsonPath("$.items[0].unitPriceDifferencePercent").value(-50))
            .andExpect(jsonPath("$.items[0].unitPriceComparison").value("CHEAPER"));

        jdbc.update("update product_variant set price = 0 where product_id = 90001");
        mockMvc.perform(get("/api/products/90001/similarities"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.items[0].unitPriceComparison").value("MORE_EXPENSIVE"))
            .andExpect(jsonPath("$.items[0].unitPriceDifferencePercent").isEmpty());
    }

    @Test
    @DisplayName("조회 수와 정렬의 허용 범위를 벗어난 입력을 거부한다")
    void validatesSizeAndSort() throws Exception {
        for (String size : new String[] {"0", "11", "-1", "abc"}) {
            mockMvc.perform(get("/api/products/90001/similarities").param("size", size))
                .andExpect(status().isBadRequest());
        }
        mockMvc.perform(get("/api/products/90001/similarities").param("sort", "UNKNOWN"))
            .andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("대상 구성품의 성분으로 주의를 판정하며 다른 구성품의 주의 성분은 섞지 않는다")
    void warningUsesMatchedPartOnly() throws Exception {
        jdbc.update("""
            insert into product_ingredient (component_id, ingredient_id, display_order)
            select 91002, ingredient_id, 0 from ingredient_group_ingredient
            where group_code = 'FRAGRANCE_ALLERGENS' order by ingredient_id limit 1
            """);
        match(90001, 90002, 0.7);
        match(91001, 91002, 0.8);
        mockMvc.perform(get("/api/products/90001/similarities"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.items[0].containsExcludedIngredient").value(false));
        mockMvc.perform(get("/api/products/90001/similarities").param("partId", "91001"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.partId").value(91001))
            .andExpect(jsonPath("$.items[0].partId").value(91002))
            .andExpect(jsonPath("$.items[0].containsExcludedIngredient").value(true));
    }

    @Test
    @DisplayName("추천 제품의 대표 용량 옵션 가격·용량과 기준 제품과의 가격 차이, 유수분을 준다")
    void includesPriceVolumeAndSensory() throws Exception {
        jdbc.update("update product_variant set price = 1500, volume_value = 150 where product_id = 90002");
        jdbc.update("""
            insert into product_variant (id, product_id, display_order, price, volume_value, volume_unit, status)
            values (91002, 90002, 1, 900, 50, 'ml', 'active')
            """);
        match(90001, 90002, 0.7);
        mockMvc.perform(get("/api/products/90001/similarities"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.items[0].price").value(1500))
            .andExpect(jsonPath("$.items[0].volumeValue").value(150))
            .andExpect(jsonPath("$.items[0].volumeUnit").value("ml"))
            .andExpect(jsonPath("$.items[0].priceDifference").value(500))
            .andExpect(jsonPath("$.items[0].moistureLevel").value(1.0))
            .andExpect(jsonPath("$.items[0].oilLevel").value(1.0));
    }

    @Test
    @DisplayName("저장된 결과가 없으면 calculated 는 false 이고 결과가 있으면 후보가 걸러져도 true 다")
    void reportsWhetherResultsAreStored() throws Exception {
        mockMvc.perform(get("/api/products/90001/similarities"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.calculated").value(false))
            .andExpect(jsonPath("$.items").isEmpty());
        match(90002, 90003, 0.1);
        mockMvc.perform(get("/api/products/90002/similarities"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.calculated").value(true))
            .andExpect(jsonPath("$.items").isEmpty());
        mockMvc.perform(get("/api/products/90009/similarities"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.partId").isEmpty())
            .andExpect(jsonPath("$.calculated").value(false))
            .andExpect(jsonPath("$.items").isEmpty());
    }

    @Test
    @DisplayName("없는 제품과 다른 제품의 구성품은 404로 응답한다")
    void validatesProductAndPartOwnership() throws Exception {
        mockMvc.perform(get("/api/products/99999999/similarities"))
            .andExpect(status().isNotFound())
            .andExpect(jsonPath("$.code").value("PRODUCT_NOT_FOUND"));
        mockMvc.perform(get("/api/products/90001/similarities").param("partId", "90002"))
            .andExpect(status().isNotFound())
            .andExpect(jsonPath("$.code").value("PRODUCT_PART_NOT_FOUND"));
    }

    @Test
    @DisplayName("계산 후 카테고리가 달라진 후보는 반환하지 않는다")
    void excludesChangedCategory() throws Exception {
        match(90001, 90002, 0.9);
        jdbc.update("update product set category_id = 3 where id = 90002");
        mockMvc.perform(get("/api/products/90001/similarities"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.items").isEmpty());
    }

    private void prepareSharedIngredientGroups() {
        // 같은 카테고리 제품 수: 글리세린·향료·주의 PEG 2, 히알루론산 2, 세라마이드 3, 판테놀 4
        // 글리세린·빠른 제외(향료)·주의 성분군(PEG)은 가장 드물어도 빼야 한다.
        jdbc.update(
            """
                insert into ingredient_group (code, display_name, tag_name, english_name, description)
                values ('GROUP_PEG_SELECTION_CAUTION', '주의 PEG', null, null, '주의 성분군')
                """
        );
        jdbc.update(
            """
                insert into ingredient_group_ingredient (group_code, ingredient_id, display_order) values
                    ('GROUP_PEG_SELECTION_CAUTION', 90007, 0),
                    ('GLYCERIN', 90001, 0), ('PANTHENOL', 90002, 0), ('HYALURONIC_ACID', 90003, 0),
                    ('CERAMIDES', 90004, 0), ('CERAMIDES', 90005, 1)
                """
        );
        jdbc.update(
            """
                insert into product_ingredient (component_id, ingredient_id, display_order) values
                    (90001, 90001, 0), (90001, 90002, 1), (90001, 90003, 2), (90001, 90004, 3),
                    (90001, 90007, 4), (90001, 9, 5),
                    (90002, 90001, 0), (90002, 90002, 1), (90002, 90003, 2), (90002, 90005, 3),
                    (90002, 90007, 4), (90002, 9, 5),
                    (90003, 90006, 0), (90004, 90002, 0), (90005, 90002, 0), (90006, 90004, 0)
                """
        );
    }

    private void match(long source, long target, double score) {
        jdbc.update("insert into product_similarity values (?, ?, ?)", source, target, score);
    }

    @Test
    @DisplayName("기준 구성품은 ID가 아닌 표시 순서로 고르고 결과는 방향별로 독립적이다")
    void selectsFirstDisplayedPartWithoutInferringReverseMatches() throws Exception {
        jdbc.update("update product_component set display_order = 1 where id = 90001");
        jdbc.update("update product_component set display_order = 0 where id = 91001");
        match(91001, 90002, 0.6);
        mockMvc.perform(get("/api/products/90001/similarities"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.partId").value(91001))
            .andExpect(jsonPath("$.items[*].id", contains(90002)));
        mockMvc.perform(get("/api/products/90002/similarities"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.calculated").value(false))
            .andExpect(jsonPath("$.items").isEmpty());
    }

    @Test
    @DisplayName("대상 구성품 동점은 ID 순으로 고르고 활성 옵션이 하나라도 있으면 노출한다")
    void breaksPartTiesAndAcceptsOneActiveVariant() throws Exception {
        match(90001, 90002, 0.6);
        match(90001, 91002, 0.6);
        jdbc.update("""
            insert into product_variant (id, product_id, display_order, price, volume_value, volume_unit, status)
            values (91002, 90002, 1, 1000, 100, 'ml', 'discontinued')
            """);
        mockMvc.perform(get("/api/products/90001/similarities"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.items[*].id", contains(90002)))
            .andExpect(jsonPath("$.items[0].partId").value(90002));
    }
}
