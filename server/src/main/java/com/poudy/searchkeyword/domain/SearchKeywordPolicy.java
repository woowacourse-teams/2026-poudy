package com.poudy.searchkeyword.domain;

import java.util.List;

public final class SearchKeywordPolicy {
    public static final List<String> DEFAULT_KEYWORDS = List.of(
        "토너",
        "선크림",
        "크림",
        "로션",
        "클렌징",
        "선스틱",
        "패드",
        "패치",
        "앰플",
        "에센스"
    );
    public static final int BUCKET_SECONDS = 600;
    public static final String REFRESH_CRON = "0 */" + BUCKET_SECONDS / 60 + " * * * *";
    // 하루 검색량을 몰라 10위까지 최소 횟수를 채우기 쉬운 7일로 시작했다. search_keyword_coverage 로그로 검색량이 충분한지 확인되면 1일로 줄이는 것을 검토한다.
    public static final int RANKING_HOURS = 168;
    public static final int COMPARISON_BUCKETS = 1;
    // 초기 노출 기준일 뿐이다. 사용자 수를 세지 않으므로 익명성이나 조작 방지를 보장하지 않는다.
    public static final int MIN_COUNT = 5;
    public static final int RANKING_SIZE = 10;

    private SearchKeywordPolicy() {
    }
}
