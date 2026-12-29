package com.poudy.product.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.containsInAnyOrder;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.poudy.exception.ErrorCode;
import com.poudy.product.domain.ProductQuery;
import com.poudy.product.domain.ProductSort;
import com.poudy.product.repository.ProductQueryRepository;
import com.poudy.product.repository.ProductRepository;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.jdbc.Sql;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

@SpringBootTest
@AutoConfigureMockMvc
@Transactional
@Sql("/db/search-test-data.sql")
@DisplayName("상품 API DB 조회")
class ProductDatabaseQueryTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private ProductQueryRepository repository;

    @Autowired
    private ProductRepository products;

    @Test
    @DisplayName("검색 후 DB 필터를 적용하고 페이지를 자르며 목록·count와 선택지의 집계가 일치한다")
    void filtersBeforePaging() throws Exception {
        addComponents("(90002, 0, 2, 1), (90004, 0, 2, 1)");
        mockMvc.perform(
            get("/api/products").param("keyword", "검증토너").param("moistureLevel", "2")
                .param("sort", "DEFAULT").param("page", "2").param("size", "1")
        )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.items[*].id").value(contains(90002)))
            .andExpect(jsonPath("$.pagination.totalElements").value(2))
            .andExpect(jsonPath("$.categories").doesNotHaveJsonPath())
            .andExpect(jsonPath("$.skinTypes").doesNotHaveJsonPath())
            .andExpect(jsonPath("$.filterOptions").doesNotExist());
        mockMvc.perform(
            get("/api/products").param("keyword", "검증토너").param("moistureLevel", "2").param("size", "1")
        )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.filterOptions.categories[0].productCount").value(2));
        mockMvc.perform(get("/api/products/count").param("keyword", "검증토너").param("moistureLevel", "2"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.count").value(2));
    }

    @ParameterizedTest
    @CsvSource({"0,0", "0.4,0", "0.5,1", "1.4,1", "1.5,2", "2.3,2", "2.4,2", "2.5,3", "3,3"})
    @DisplayName("응답한 수분감·유분감 단계로 필터하면 그 제품이 나오고 다른 단계로는 나오지 않는다")
    void filtersByDisplayedLevel(double stored, int displayed) throws Exception {
        addComponents("(90002, 0, %s, %s)".formatted(stored, stored));

        for (String name : List.of("moistureLevel", "oilLevel")) {
            for (int level = 0; level <= 3; level++) {
                int expected = level == displayed ? 1 : 0;
                mockMvc.perform(
                    get("/api/products/count").param("keyword", "검증토너").param(name, String.valueOf(level))
                )
                    .andExpect(status().isOk()).andExpect(jsonPath("$.count").value(expected));
            }
            mockMvc.perform(
                get("/api/products").param("keyword", "검증토너").param(name, String.valueOf(displayed))
            )
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[*].id").value(contains(90002)))
                .andExpect(jsonPath("$.items[0]." + name).value((double) displayed));
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {"moistureLevel", "oilLevel"})
    @DisplayName("여러 단계를 고르면 고른 단계의 구간에 드는 제품을 빠짐없이 찾는다")
    void filtersByLevelRange(String name) throws Exception {
        addComponents("(90001, 0, 1.4, 1.4), (90002, 0, 1.5, 1.5), (90003, 0, 2.4, 2.4), (90004, 0, 3, 3)");

        mockMvc.perform(
            get("/api/products").param("brandIds", "90000").param(name, "2", "3").param("sort", "CREATED_ASC")
        )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.items[*].id").value(containsInAnyOrder(90002, 90003, 90004)));
        mockMvc.perform(get("/api/products/count").param("brandIds", "90000").param(name, "2", "3"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.count").value(3));
        mockMvc.perform(get("/api/products/count").param("brandIds", "90000").param(name, "0", "1", "2", "3"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.count").value(4));
    }

    @ParameterizedTest
    @CsvSource({"moistureLevel,1.2", "moistureLevel,4", "oilLevel,-1", "oilLevel,2.5"})
    @DisplayName("정수가 아니거나 0~3 을 벗어난 수분감·유분감 필터는 400 으로 거절한다")
    void rejectsInvalidLevel(String name, String value) throws Exception {
        mockMvc.perform(get("/api/products").param(name, value))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value(ErrorCode.INVALID_QUERY_PARAMETER.name()));
    }

    @Test
    @DisplayName("검색어가 있으면 기본순이 DB 관련도 순서를 필터와 페이지 이후에도 보존한다")
    void defaultsToSearchRank() throws Exception {
        addComponents("(90001, 0, 2, 1), (90004, 0, 2, 1)");
        for (String sort : List.of("", "DEFAULT")) {
            var request = get("/api/products").param("keyword", "검증토너")
                .param("moistureLevel", "2").param("size", "1");
            if (!sort.isEmpty()) {
                request.param("sort", sort);
            }
            mockMvc.perform(request)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[*].id").value(contains(90001)))
                .andExpect(jsonPath("$.pagination.totalElements").value(2));
            mockMvc.perform(request.param("page", "2"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[*].id").value(contains(90004)));
        }
    }

    @Test
    @DisplayName("검색어 없는 기본순은 한국 시간 어제까지 30일 조회수로 필터 후 페이지를 정한다")
    void defaultsToThirtyCompletedDaysOfViews() throws Exception {
        LocalDate today = LocalDate.now(ZoneId.of("Asia/Seoul"));
        jdbc.update("delete from product_daily_view");
        jdbc.update(
            "insert into product_daily_view (view_date, product_id, view_count) values (?, 90001, 2)",
            today.minusDays(30)
        );
        jdbc.update(
            "insert into product_daily_view (view_date, product_id, view_count) values (?, 90004, 2)",
            today.minusDays(1)
        );
        jdbc.update(
            "insert into product_daily_view (view_date, product_id, view_count) values (?, 90002, 10000)",
            today.minusDays(31)
        );
        jdbc.update(
            "insert into product_daily_view (view_date, product_id, view_count) values (?, 90003, 10000)",
            today
        );

        for (int page = 1; page <= 3; page++) {
            long expected = switch (page) {
                case 1 -> 90001L;
                case 2 -> 90004L;
                default -> 90002L;
            };
            mockMvc.perform(
                get("/api/products").param("brandIds", "90000")
                    .param("page", String.valueOf(page)).param("size", "1")
            )
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].id").value(expected));
        }
    }

    @Test
    @DisplayName("등록순은 조회수와 무관하게 등록 시각·ID 오름차순으로 페이지를 나눈다")
    void sortsByCreationTime() throws Exception {
        jdbc.update("update product set created_at = '2026-01-03' where brand_id = 90000");
        jdbc.update("update product set created_at = '2026-01-01' where id in (90002, 90004)");
        jdbc.update("update product set created_at = '2026-01-02' where id = 90001");
        jdbc.update(
            "insert into product_daily_view (view_date, product_id, view_count) values (?, 90001, 10000) "
                + "on conflict (view_date, product_id) do update set view_count = 10000",
            LocalDate.now(ZoneId.of("Asia/Seoul")).minusDays(1)
        );

        mockMvc.perform(
            get("/api/products").param("brandIds", "90000").param("sort", "CREATED_ASC").param("size", "2")
        )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.items[*].id").value(contains(90002, 90004)));
        mockMvc.perform(
            get("/api/products").param("brandIds", "90000").param("sort", "CREATED_ASC")
                .param("size", "2").param("page", "2")
        )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.items[0].id").value(90001));
    }

    @Test
    @DisplayName("단가는 대표 옵션의 ml·g 수치를 비교하고 ea·0은 양방향 모두 ID순으로 뒤에 둔다")
    void sortsByRepresentativeUnitPrice() throws Exception {
        jdbc.update(
            "update product_variant set price = 1000, volume_value = 10, volume_unit = 'ml' where product_id = 90001"
        );
        jdbc.update(
            "update product_variant set price = 2000, volume_value = 20, volume_unit = 'g' where product_id = 90002"
        );
        jdbc.update(
            "update product_variant set price = 3000, volume_value = 10, volume_unit = 'g' where product_id = 90003"
        );
        jdbc.update(
            "update product_variant set price = 100, volume_value = 1, volume_unit = 'ea' where product_id = 90004"
        );
        jdbc.update(
            "update product_variant set price = 100, volume_value = 0, volume_unit = 'ml' where product_id = 90008"
        );

        mockMvc.perform(get("/api/products").param("keyword", "검증토너").param("sort", "UNIT_PRICE_ASC"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.items[*].id").value(contains(90001, 90002, 90003, 90004, 90008)));
        mockMvc.perform(get("/api/products").param("keyword", "검증토너").param("sort", "UNIT_PRICE_DESC"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.items[*].id").value(contains(90003, 90001, 90002, 90004, 90008)));
        mockMvc.perform(
            get("/api/products").param("keyword", "검증토너").param("sort", "UNIT_PRICE_ASC")
                .param("page", "2").param("size", "2")
        )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.items[*].id").value(contains(90003, 90004)));
    }

    @Test
    @DisplayName("가격 없는 제품은 가격순과 단가순 모두 양방향으로 맨 뒤에 두고 가격을 null로 준다")
    void sortsPricelessProductsLast() throws Exception {
        jdbc.update(
            "update product_variant set price = 1000, volume_value = 10, volume_unit = 'ml' where product_id = 90002"
        );
        jdbc.update(
            "update product_variant set price = 3000, volume_value = 10, volume_unit = 'ml' where product_id = 90003"
        );
        jdbc.update(
            "update product_variant set price = null, volume_value = 10, volume_unit = 'ml' where product_id = 90001"
        );
        jdbc.update(
            "update product_variant set price = 100, volume_value = 1, volume_unit = 'ea' where product_id = 90004"
        );
        jdbc.update(
            "update product_variant set price = 100, volume_value = 0, volume_unit = 'ml' where product_id = 90008"
        );

        mockMvc.perform(get("/api/products").param("keyword", "검증토너").param("sort", "PRICE_ASC"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.items[*].id").value(contains(90004, 90008, 90002, 90003, 90001)))
            .andExpect(jsonPath("$.items[4].price").value(nullValue()));
        mockMvc.perform(get("/api/products").param("keyword", "검증토너").param("sort", "PRICE_DESC"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.items[*].id").value(contains(90003, 90002, 90004, 90008, 90001)));
        mockMvc.perform(get("/api/products").param("keyword", "검증토너").param("sort", "UNIT_PRICE_ASC"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.items[*].id").value(contains(90002, 90003, 90001, 90004, 90008)));
        mockMvc.perform(get("/api/products").param("keyword", "검증토너").param("sort", "UNIT_PRICE_DESC"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.items[*].id").value(contains(90003, 90002, 90001, 90004, 90008)));
    }

    @ParameterizedTest
    @CsvSource({"NAME_ASC", "NAME_DESC", "UNKNOWN"})
    @DisplayName("새 계약에 없는 정렬값은 요청 검증 오류로 거절한다")
    void rejectsUnsupportedSort(String sort) throws Exception {
        mockMvc.perform(get("/api/products").param("sort", sort))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value(ErrorCode.INVALID_QUERY_PARAMETER.name()));
    }

    @Test
    @DisplayName("복합 검색 목록과 count는 모든 토큰이 일치하는 상품만 포함한다")
    void requiresAllSearchTokens() throws Exception {
        mockMvc.perform(get("/api/products").param("keyword", "라운드랩 검증독도"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.items[*].id").value(contains(90006)))
            .andExpect(jsonPath("$.pagination.totalElements").value(1));
        mockMvc.perform(get("/api/products/count").param("keyword", "라운드랩 검증독도"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.count").value(1));
        mockMvc.perform(get("/api/products").param("keyword", "검증토너 없는단어"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.items").isEmpty());
    }

    @Test
    @DisplayName("상품 제안은 DB 검색 순위와 페이지 밖에서도 전체 개수를 유지한다")
    void usesSearchRankAndTotal() throws Exception {
        mockMvc.perform(get("/api/products/suggestions").param("keyword", "검증토너").param("size", "3"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.items[*].id").value(contains(90001, 90004, 90002)))
            .andExpect(jsonPath("$.pagination.totalElements").value(5));
        mockMvc.perform(
            get("/api/products/suggestions").param("keyword", "검증토너")
                .param("page", "2147483647").param("size", "20")
        )
            .andExpect(status().isOk()).andExpect(jsonPath("$.items").isEmpty())
            .andExpect(jsonPath("$.pagination.totalElements").value(5));
    }

    @ParameterizedTest
    @CsvSource({"PDRN,90005,0,4", "ㅍㄷㅇㅇ,90005,0,4", "검증스내일,90012,0,5", "검증젤,90013,2,5"})
    @DisplayName("영문·초성·교정과 보조 문자의 강조 구간은 DB 계산을 그대로 반환한다")
    void mapsDatabaseHighlight(String keyword, long id, int start, int end) throws Exception {
        mockMvc.perform(get("/api/products/suggestions").param("keyword", keyword))
            .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].id").value(id))
            .andExpect(jsonPath("$.items[0].match.field").value("PRODUCT_NAME"))
            .andExpect(jsonPath("$.items[0].match.startIndex").value(start))
            .andExpect(jsonPath("$.items[0].match.endIndexExclusive").value(end));
    }

    @Test
    @DisplayName("최저가와 판매 상태가 아닌 첫 옵션 가격으로 정렬하고 동률은 ID로 정렬한다")
    void sortsByRepresentativeVariant() throws Exception {
        jdbc.update("update product_variant set price = 2000, status = 'discontinued' where product_id = 90001");
        jdbc.update("""
            insert into product_variant (id, product_id, display_order, price, volume_value, volume_unit, status)
            values (99001, 90001, 1, 100, 10, 'ml', 'active')
            """);
        mockMvc.perform(get("/api/products").param("keyword", "검증토너").param("sort", "PRICE_DESC").param("size", "2"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.items[*].id").value(contains(90001, 90002)))
            .andExpect(jsonPath("$.items[0].price").value(2000));
        mockMvc.perform(get("/api/products").param("keyword", "검증토너").param("sort", "PRICE_ASC").param("size", "1"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].id").value(90002));
    }

    @Test
    @DisplayName("여러 구성품의 중복 성분은 상품 개수를 늘리지 않고 구성품별 전성분 순서는 보존한다")
    void preservesIngredientOrderAndCountsProducts() throws Exception {
        addIngredients();
        ProductQuery query = new ProductQuery(
            null,
            null,
            null,
            null,
            null,
            List.of(90001L, 90002L),
            null,
            null,
            null,
            null,
            null,
            false,
            List.of()
        );
        var page = repository.find(query, ProductSort.DEFAULT, 1, 1);
        assertThat(page.totalElements()).isEqualTo(1);
        assertThat(repository.count(query)).isEqualTo(1);
        assertThat(
            products.findById(page.items().getFirst().id()).orElseThrow().firstPart().orElseThrow().ingredients().ids()
        )
            .containsExactly(90002L, 90001L);
        mockMvc.perform(
            get("/api/products/count").param("includeIngredientIds", "90001")
                .param("excludeIngredientIds", "90002")
        )
            .andExpect(status().isOk()).andExpect(jsonPath("$.count").value(0));
        mockMvc.perform(get("/api/products/90001"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.productParts[*].name").value(contains("첫 구성품", "둘째 구성품")))
            .andExpect(jsonPath("$.productParts[0].ingredients").doesNotExist())
            .andExpect(jsonPath("$.selectedPart.name").value("첫 구성품"))
            .andExpect(jsonPath("$.selectedPart.ingredients[*].id").value(contains(90002, 90001)))
            .andExpect(jsonPath("$.ingredients").doesNotExist())
            .andExpect(jsonPath("$.skinEffectGroups").doesNotExist())
            .andExpect(jsonPath("$.excludeGroups").doesNotExist());
    }

    @Test
    @DisplayName("성분이 속한 모든 주의 기준을 코드 순서와 DB 태그 문구로 반환한다")
    void returnsAllIngredientCautionsFromDatabase() throws Exception {
        jdbc.update(
            "update ingredient_group set tag_name = '향료 태그', display_name = '바뀐 표시명' where code = 'FRAGRANCE_ALLERGENS'"
        );
        jdbc.update("""
            insert into ingredient_group_ingredient (group_code, ingredient_id, display_order)
            select 'SULFATES', 9, coalesce(max(display_order), -1) + 1
            from ingredient_group_ingredient where group_code = 'SULFATES'
            """);

        mockMvc.perform(get("/api/products/15"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.selectedPart.ingredients[*].id").value(contains(20, 9)))
            .andExpect(jsonPath("$.selectedPart.ingredients[0].cautions.length()").value(1))
            .andExpect(
                jsonPath("$.selectedPart.ingredients[1].cautions[*].code")
                    .value(contains("FRAGRANCE_ALLERGENS", "SULFATES"))
            )
            .andExpect(jsonPath("$.selectedPart.ingredients[1].cautions[*].label").value(contains("향료 태그", "설페이트")));
    }

    @Test
    @DisplayName("구성품마다 자기 성분만으로 제외 성분군 포함 여부를 판정한다")
    void judgesExcludeGroupsPerPart() throws Exception {
        addIngredients();
        jdbc.update("""
            insert into ingredient_group_ingredient (group_code, ingredient_id, display_order)
            select 'SULFATES', 90001, coalesce(max(display_order), -1) + 1
            from ingredient_group_ingredient where group_code = 'SULFATES'
            """);
        mockMvc.perform(get("/api/products/90001"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.productParts[*].cautionCount").value(contains(1, 0)))
            .andExpect(jsonPath("$.selectedPart.ingredients[0].cautions").isEmpty())
            .andExpect(jsonPath("$.selectedPart.ingredients[1].cautions[0].code").value("SULFATES"))
            .andExpect(
                jsonPath("$.selectedPart.excludeGroups[?(@.name == '설페이트 성분')].contains").value(contains(true))
            );
        mockMvc.perform(get("/api/products/90001").param("partId", String.valueOf(partIdAt(1))))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.selectedPart.name").value("둘째 구성품"))
            .andExpect(jsonPath("$.selectedPart.ingredients[*].id").value(contains(90002)))
            .andExpect(jsonPath("$.selectedPart.ingredients[0].cautions").isEmpty())
            .andExpect(
                jsonPath("$.selectedPart.excludeGroups[?(@.name == '설페이트 성분')].contains").value(contains(false))
            );
    }

    @Test
    @DisplayName("다른 제품의 구성품을 고르면 구성품 없음으로 404를 반환한다")
    void rejectsPartOfOtherProduct() throws Exception {
        addIngredients();
        mockMvc.perform(get("/api/products/90002").param("partId", String.valueOf(partIdAt(0))))
            .andExpect(status().isNotFound())
            .andExpect(jsonPath("$.code").value(ErrorCode.PRODUCT_PART_NOT_FOUND.name()));
    }

    private long partIdAt(int displayOrder) {
        return jdbc.queryForObject(
            "select id from product_component where product_id = 90001 and display_order = ?",
            Long.class,
            displayOrder
        );
    }

    @Test
    @DisplayName("고민별 결과만 제공하고 선택한 구성품의 성분만 사용한다")
    void returnsConcernsForSelectedPart() throws Exception {
        addIngredients();
        jdbc.update("""
            insert into tag (category_code, code, name) values
                ('BIOLOGICAL_EFFECT', 'HYDRATION_RELATED', '서버 수분 효능명'),
                ('BIOLOGICAL_EFFECT', 'BARRIER_SUPPORT_RELATED', '서버 장벽 효능명')
            on conflict (code) do update set name = excluded.name
            """);
        jdbc.update("""
            insert into ingredient_tag (ingredient_id, tag_code, display_order) values
                (90001, 'HYDRATION_RELATED', 0), (90002, 'BARRIER_SUPPORT_RELATED', 0)
            """);

        mockMvc.perform(get("/api/products/90001"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.selectedPart.skinEffectGroups").doesNotExist())
            .andExpect(jsonPath("$.selectedPart.concernGroups[*].code").value(contains("DRYNESS", "UNEVEN_TEXTURE")))
            .andExpect(
                jsonPath("$.selectedPart.concernGroups[0].effects[*].name")
                    .value(contains("서버 수분 효능명", "서버 장벽 효능명"))
            )
            .andExpect(jsonPath("$.selectedPart.concernGroups[0].items[0].type").value("INGREDIENT"))
            .andExpect(jsonPath("$.selectedPart.concernGroups[0].items.length()").value(2))
            .andExpect(jsonPath("$.selectedPart.concernGroups[0].items[0].id").value(90002))
            .andExpect(jsonPath("$.selectedPart.concernGroups[0].items[1].id").value(90001))
            .andExpect(jsonPath("$.selectedPart.ingredients[*].id").value(contains(90002, 90001)));

        mockMvc.perform(get("/api/products/90001").param("partId", String.valueOf(partIdAt(1))))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.selectedPart.concernGroups[*].code").value(contains("DRYNESS")))
            .andExpect(
                jsonPath("$.selectedPart.concernGroups[0].effects[*].code")
                    .value(contains("BARRIER_SUPPORT_RELATED"))
            )
            .andExpect(jsonPath("$.selectedPart.concernGroups[0].items[0].id").value(90002));

        jdbc.update("delete from ingredient_tag where ingredient_id in (90001, 90002)");
        mockMvc.perform(get("/api/products/90001"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.selectedPart.concernGroups").isEmpty());
    }

    @Test
    @DisplayName("DB에서 변경한 제외 성분군 매핑을 필터와 충돌 검사에 함께 반영한다")
    void readsCurrentExcludeGroup() throws Exception {
        addIngredients();
        jdbc.update("""
            insert into ingredient_group_ingredient (group_code, ingredient_id, display_order)
            select 'SULFATES', 90002, coalesce(max(display_order), -1) + 1
            from ingredient_group_ingredient where group_code = 'SULFATES'
            """);
        mockMvc.perform(get("/api/products/count").param("keyword", "검증토너").param("excludeCodes", "SULFATES"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.count").value(4));
        for (String path : List.of("/api/products", "/api/products/count")) {
            mockMvc.perform(get(path).param("includeIngredientIds", "90002").param("excludeCodes", "SULFATES"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("CONFLICTING_INGREDIENT_FILTER"));
        }
    }

    @Test
    @DisplayName("목록이 비어도 자기 조건을 풀어 계산한 필터 선택지는 유지된다")
    void keepsOptionsForEmptyResult() throws Exception {
        mockMvc.perform(get("/api/products").param("keyword", "검증토너").param("brandIds", "999999"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.items").isEmpty())
            .andExpect(jsonPath("$.brands").doesNotHaveJsonPath())
            .andExpect(jsonPath("$.filterOptions.brands[*].id").value(contains(90000)))
            .andExpect(jsonPath("$.filterOptions.categories").isEmpty())
            .andExpect(jsonPath("$.filterOptions.skinOptions").isEmpty());
    }

    @Test
    @DisplayName("포함 성분은 구성품을 합쳐 판정하며 중복 입력은 결과와 facet을 바꾸지 않는다")
    void includedIngredientsAcrossPartsAndDuplicates() throws Exception {
        addIngredients();
        jdbc.update("delete from product_ingredient where ingredient_id = 90001");
        jdbc.update("""
            insert into product_ingredient (component_id, display_order, ingredient_id)
            select id, 1, 90001 from product_component where product_id = 90001 and display_order = 1
            """);
        for (String included : List.of("90001,90002")) {
            mockMvc.perform(get("/api/products").param("includeIngredientIds", included))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[*].id").value(contains(90001)))
                .andExpect(jsonPath("$.pagination.totalElements").value(1))
                .andExpect(jsonPath("$.filterOptions.categories[0].productCount").value(1))
                .andExpect(jsonPath("$.filterOptions.brands[*].id").value(contains(90000)));
            mockMvc.perform(get("/api/products/count").param("includeIngredientIds", included))
                .andExpect(status().isOk()).andExpect(jsonPath("$.count").value(1));
        }
        var duplicateQuery = new ProductQuery(
            null,
            null,
            null,
            null,
            null,
            List.of(90001L, 90002L, 90001L),
            null,
            null,
            null,
            null,
            null,
            false,
            List.of()
        );
        assertThat(repository.count(duplicateQuery)).isEqualTo(1);
        assertThat(repository.find(duplicateQuery, ProductSort.DEFAULT, 1, 20).items())
            .extracting(item -> item.id()).containsExactly(90001L);
        mockMvc.perform(get("/api/products").param("includeIngredientIds", "90001,90002,90001"))
            .andExpect(status().isBadRequest());
        mockMvc.perform(
            get("/api/products").param("includeIngredientIds", "90001,90002")
                .param("excludeIngredientIds", "90003")
        )
            .andExpect(status().isOk()).andExpect(jsonPath("$.items[*].id").value(contains(90001)));
    }

    private void addComponents(String values) {
        jdbc.update(
            "insert into product_component (product_id, display_order, moisture_level, oil_level) values " + values
        );
    }

    private void addIngredients() {
        jdbc.update("""
            insert into product_component (product_id, display_order, name, moisture_level, oil_level)
            values (90001, 0, '첫 구성품', 1, 1), (90001, 1, '둘째 구성품', 1, 1)
            """);
        jdbc.update("""
            insert into product_ingredient (component_id, display_order, ingredient_id)
            select pc.id, mapping.ingredient_order, mapping.ingredient_id
            from (values
                (90001::bigint, 0, 0, 90002::bigint),
                (90001::bigint, 0, 1, 90001::bigint),
                (90001::bigint, 1, 0, 90002::bigint)
            ) mapping(product_id, component_order, ingredient_order, ingredient_id)
            join product_component pc
              on pc.product_id = mapping.product_id
             and pc.display_order = mapping.component_order
            """);
    }
}
