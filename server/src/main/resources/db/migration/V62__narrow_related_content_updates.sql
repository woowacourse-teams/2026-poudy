ALTER TABLE product ADD COLUMN preview_updated_at TIMESTAMP NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Seoul');

ALTER TABLE product DISABLE TRIGGER seo_stamp;
ALTER TABLE product DISABLE TRIGGER seo_related;
UPDATE product SET preview_updated_at = updated_at;
ALTER TABLE product ENABLE TRIGGER seo_stamp;
ALTER TABLE product ENABLE TRIGGER seo_related;

CREATE OR REPLACE FUNCTION seo_stamp_content_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF (to_jsonb(OLD) - 'updated_at' - 'created_at' - 'is_sensitive_skin' - 'preview_updated_at')
        IS DISTINCT FROM (to_jsonb(NEW) - 'updated_at' - 'created_at' - 'is_sensitive_skin' - 'preview_updated_at') THEN
        NEW.updated_at := greatest(NEW.updated_at, statement_timestamp() AT TIME ZONE 'Asia/Seoul');
    END IF;
    RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION seo_touch_products(ids bigint[]) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    UPDATE product SET updated_at = greatest(updated_at, statement_timestamp() AT TIME ZONE 'Asia/Seoul')
    WHERE id = ANY(ids) AND updated_at < (statement_timestamp() AT TIME ZONE 'Asia/Seoul');
END $$;

CREATE FUNCTION seo_touch_previews(ids bigint[]) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    UPDATE product SET preview_updated_at = greatest(preview_updated_at, statement_timestamp() AT TIME ZONE 'Asia/Seoul')
    WHERE id = ANY(ids) AND preview_updated_at < (statement_timestamp() AT TIME ZONE 'Asia/Seoul');
    PERFORM seo_touch_products(ids || ARRAY(
        SELECT source.product_id FROM product_similarity similarity
        JOIN product_component source ON source.id = similarity.component_id
        JOIN product_component target ON target.id = similarity.similar_component_id
        WHERE target.product_id = ANY(ids)
    ));
END $$;

CREATE FUNCTION seo_touch_ingredient_rows(ids bigint[]) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    UPDATE ingredient SET updated_at = greatest(updated_at, statement_timestamp() AT TIME ZONE 'Asia/Seoul')
    WHERE id = ANY(ids) AND updated_at < (statement_timestamp() AT TIME ZONE 'Asia/Seoul');
END $$;

CREATE OR REPLACE FUNCTION seo_touch_ingredients(ids bigint[]) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    PERFORM seo_touch_ingredient_rows(ids);
    PERFORM seo_touch_products(ARRAY(SELECT pc.product_id FROM product_component pc
        JOIN product_ingredient pi ON pi.component_id = pc.id WHERE pi.ingredient_id = ANY(ids)));
END $$;

CREATE OR REPLACE FUNCTION seo_touch_related_content() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    old_row jsonb := to_jsonb(OLD);
    new_row jsonb := to_jsonb(NEW);
    ids bigint[];
    codes text[];
BEGIN
    IF TG_OP = 'UPDATE' AND (old_row - 'updated_at' - 'created_at' - 'is_sensitive_skin' - 'preview_updated_at')
        IS NOT DISTINCT FROM (new_row - 'updated_at' - 'created_at' - 'is_sensitive_skin' - 'preview_updated_at') THEN RETURN NULL; END IF;

    IF TG_TABLE_NAME IN ('product_variant', 'product_mark') THEN
        PERFORM seo_touch_previews(ARRAY[(old_row->>'product_id')::bigint, (new_row->>'product_id')::bigint]);
    ELSIF TG_TABLE_NAME = 'product_component' THEN
        PERFORM seo_touch_products(ARRAY[(old_row->>'product_id')::bigint, (new_row->>'product_id')::bigint]);
        IF TG_OP <> 'UPDATE'
            OR (old_row - 'updated_at' - 'moisture_level' - 'oil_level' - 'manufacturer_id' - 'manufacturing_country')
                IS DISTINCT FROM (new_row - 'updated_at' - 'moisture_level' - 'oil_level' - 'manufacturer_id' - 'manufacturing_country') THEN
            PERFORM seo_touch_ingredient_rows(ARRAY(SELECT ingredient_id FROM product_ingredient
                WHERE component_id IN ((old_row->>'id')::bigint, (new_row->>'id')::bigint)));
        END IF;
    ELSIF TG_TABLE_NAME IN ('product_ingredient', 'product_similarity') THEN
        ids := ARRAY[(old_row->>'component_id')::bigint, (new_row->>'component_id')::bigint];
        PERFORM seo_touch_products(ARRAY(SELECT product_id FROM product_component WHERE id = ANY(ids)));
        IF TG_TABLE_NAME = 'product_ingredient' THEN
            PERFORM seo_touch_ingredient_rows(ARRAY[(old_row->>'ingredient_id')::bigint, (new_row->>'ingredient_id')::bigint]);
        END IF;
    ELSIF TG_TABLE_NAME IN ('ingredient_alias', 'ingredient_source', 'ingredient_tag', 'ingredient_group_ingredient') THEN
        PERFORM seo_touch_ingredients(ARRAY[(old_row->>'ingredient_id')::bigint, (new_row->>'ingredient_id')::bigint]);
    ELSIF TG_TABLE_NAME = 'ingredient' THEN
        PERFORM seo_touch_ingredients(ARRAY[(new_row->>'id')::bigint]);
    ELSIF TG_TABLE_NAME = 'tag' THEN
        codes := ARRAY[old_row->>'code', new_row->>'code'];
        PERFORM seo_touch_ingredients(ARRAY(SELECT ingredient_id FROM ingredient_tag WHERE tag_code = ANY(codes)));
    ELSIF TG_TABLE_NAME = 'ingredient_group' THEN
        codes := ARRAY[old_row->>'code', new_row->>'code'];
        PERFORM seo_touch_ingredients(ARRAY(SELECT ingredient_id FROM ingredient_group_ingredient WHERE group_code = ANY(codes)));
    ELSIF TG_TABLE_NAME = 'brand' THEN
        PERFORM seo_touch_previews(ARRAY(SELECT id FROM product WHERE brand_id IN ((old_row->>'id')::bigint, (new_row->>'id')::bigint)));
    ELSIF TG_TABLE_NAME = 'manufacturer' THEN
        PERFORM seo_touch_products(ARRAY(SELECT product_id FROM product_component
            WHERE manufacturer_id IN ((old_row->>'id')::bigint, (new_row->>'id')::bigint)));
    ELSIF TG_TABLE_NAME = 'category' THEN
        ids := ARRAY[(old_row->>'id')::bigint, (new_row->>'id')::bigint];
        PERFORM seo_touch_products(ARRAY(SELECT id FROM product WHERE category_id IN (SELECT id FROM category WHERE id = ANY(ids) OR parent_id = ANY(ids))));
    ELSIF TG_TABLE_NAME = 'product' THEN
        PERFORM seo_touch_previews(ARRAY[(new_row->>'id')::bigint]);
        IF TG_OP = 'INSERT' OR old_row->>'brand_id' IS DISTINCT FROM new_row->>'brand_id'
            OR old_row->>'category_id' IS DISTINCT FROM new_row->>'category_id' THEN
            UPDATE brand SET updated_at = greatest(updated_at, statement_timestamp() AT TIME ZONE 'Asia/Seoul')
            WHERE id IN ((old_row->>'brand_id')::bigint, (new_row->>'brand_id')::bigint);
            UPDATE category SET updated_at = greatest(updated_at, statement_timestamp() AT TIME ZONE 'Asia/Seoul')
            WHERE id IN (SELECT id FROM category WHERE id IN ((old_row->>'category_id')::bigint, (new_row->>'category_id')::bigint)
                OR id IN (SELECT parent_id FROM category WHERE id IN ((old_row->>'category_id')::bigint, (new_row->>'category_id')::bigint)));
        END IF;
    END IF;
    RETURN NULL;
END $$;
