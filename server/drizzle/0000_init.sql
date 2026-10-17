CREATE TYPE "public"."banner_tone" AS ENUM('info', 'success', 'warning');--> statement-breakpoint
CREATE TYPE "public"."block_kind" AS ENUM('how_it_works', 'why_us');--> statement-breakpoint
CREATE TYPE "public"."catering_status" AS ENUM('new', 'contacted', 'quoted', 'booked', 'declined');--> statement-breakpoint
CREATE TYPE "public"."contact_status" AS ENUM('new', 'read', 'replied', 'archived');--> statement-breakpoint
CREATE TYPE "public"."fulfillment_type" AS ENUM('pickup', 'delivery');--> statement-breakpoint
CREATE TYPE "public"."image_format" AS ENUM('avif', 'webp', 'jpeg', 'png');--> statement-breakpoint
CREATE TYPE "public"."order_source" AS ENUM('web', 'agent', 'admin');--> statement-breakpoint
CREATE TYPE "public"."order_status" AS ENUM('pending', 'confirmed', 'ready', 'completed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."tag_kind" AS ENUM('dietary', 'allergen', 'general');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('customer', 'staff', 'admin');--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_id" uuid,
	"actor_email" text NOT NULL,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text NOT NULL,
	"summary" text DEFAULT '' NOT NULL,
	"changes_before" jsonb,
	"changes_after" jsonb,
	"ip" text,
	"request_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "audit_len" CHECK (char_length("audit_logs"."action") <= 80 and char_length("audit_logs"."entity_type") <= 60 and char_length("audit_logs"."entity_id") <= 80 and char_length("audit_logs"."summary") <= 500)
);
--> statement-breakpoint
CREATE TABLE "business_hours" (
	"settings_id" smallint DEFAULT 1 NOT NULL,
	"day" smallint NOT NULL,
	"open_time" text NOT NULL,
	"close_time" text NOT NULL,
	"closed" boolean DEFAULT false NOT NULL,
	CONSTRAINT "business_hours_settings_id_day_pk" PRIMARY KEY("settings_id","day"),
	CONSTRAINT "business_hours_day" CHECK ("business_hours"."day" between 0 and 6),
	CONSTRAINT "business_hours_times" CHECK ("business_hours"."open_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and "business_hours"."close_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
	CONSTRAINT "business_hours_order" CHECK ("business_hours"."closed" or "business_hours"."close_time" > "business_hours"."open_time")
);
--> statement-breakpoint
CREATE TABLE "categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"description" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "categories_slug_fmt" CHECK ("categories"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length("categories"."slug") <= 120),
	CONSTRAINT "categories_name_len" CHECK (char_length("categories"."name") between 1 and 120)
);
--> statement-breakpoint
CREATE TABLE "catering_replies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL,
	"body" text NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	"by_user_id" uuid,
	CONSTRAINT "catering_replies_body" CHECK (char_length("catering_replies"."body") between 1 and 2000)
);
--> statement-breakpoint
CREATE TABLE "catering_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"phone" text NOT NULL,
	"email" text NOT NULL,
	"event_date" date NOT NULL,
	"event_type" text,
	"guests" integer NOT NULL,
	"budget_cents" bigint,
	"preferences" text DEFAULT '' NOT NULL,
	"message" text DEFAULT '' NOT NULL,
	"status" "catering_status" DEFAULT 'new' NOT NULL,
	"quoted_amount_cents" bigint,
	"admin_notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "catering_email_lower" CHECK ("catering_requests"."email" = lower("catering_requests"."email")),
	CONSTRAINT "catering_guests" CHECK ("catering_requests"."guests" between 1 and 10000),
	CONSTRAINT "catering_money" CHECK (("catering_requests"."budget_cents" is null or "catering_requests"."budget_cents" >= 0) and ("catering_requests"."quoted_amount_cents" is null or "catering_requests"."quoted_amount_cents" >= 0))
);
--> statement-breakpoint
CREATE TABLE "closures" (
	"settings_id" smallint DEFAULT 1 NOT NULL,
	"date" date NOT NULL,
	"reason" text,
	CONSTRAINT "closures_settings_id_date_pk" PRIMARY KEY("settings_id","date"),
	CONSTRAINT "closures_reason_len" CHECK ("closures"."reason" is null or char_length("closures"."reason") <= 200)
);
--> statement-breakpoint
CREATE TABLE "contact_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"phone" text,
	"message" text NOT NULL,
	"status" "contact_status" DEFAULT 'new' NOT NULL,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contact_email_lower" CHECK ("contact_messages"."email" = lower("contact_messages"."email")),
	CONSTRAINT "contact_message_len" CHECK (char_length("contact_messages"."message") between 1 and 2000)
);
--> statement-breakpoint
CREATE TABLE "contact_replies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"message_id" uuid NOT NULL,
	"body" text NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	"by_user_id" uuid,
	CONSTRAINT "contact_replies_body" CHECK (char_length("contact_replies"."body") between 1 and 2000)
);
--> statement-breakpoint
CREATE TABLE "delivery_zone_postal_codes" (
	"postal_code" text PRIMARY KEY NOT NULL,
	"zone_id" uuid NOT NULL,
	CONSTRAINT "delivery_zone_codes_len" CHECK (char_length("delivery_zone_postal_codes"."postal_code") between 1 and 20)
);
--> statement-breakpoint
CREATE TABLE "delivery_zones" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"settings_id" smallint DEFAULT 1 NOT NULL,
	"name" text NOT NULL,
	"fee_cents" bigint NOT NULL,
	"min_order_cents" bigint DEFAULT 0 NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "delivery_zones_money" CHECK ("delivery_zones"."fee_cents" >= 0 and "delivery_zones"."min_order_cents" >= 0),
	CONSTRAINT "delivery_zones_name_len" CHECK (char_length("delivery_zones"."name") between 1 and 120)
);
--> statement-breakpoint
CREATE TABLE "faqs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"question" text NOT NULL,
	"answer" text NOT NULL,
	"published" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "faqs_len" CHECK (char_length("faqs"."question") between 1 and 200 and char_length("faqs"."answer") between 1 and 20000)
);
--> statement-breakpoint
CREATE TABLE "home_blocks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "block_kind" NOT NULL,
	"position" integer NOT NULL,
	"icon" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	CONSTRAINT "home_blocks_icon" CHECK ("home_blocks"."icon" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length("home_blocks"."icon") <= 40),
	CONSTRAINT "home_blocks_len" CHECK (char_length("home_blocks"."title") between 1 and 120 and char_length("home_blocks"."body") between 1 and 2000)
);
--> statement-breakpoint
CREATE TABLE "home_content" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"hero_eyebrow" text DEFAULT '' NOT NULL,
	"hero_headline" text DEFAULT '' NOT NULL,
	"hero_subheadline" text DEFAULT '' NOT NULL,
	"hero_image_media_id" uuid,
	"hero_primary_cta_label" text,
	"hero_primary_cta_href" text,
	"hero_secondary_cta_label" text,
	"hero_secondary_cta_href" text,
	"catering_active" boolean DEFAULT false NOT NULL,
	"catering_title" text DEFAULT '' NOT NULL,
	"catering_body" text DEFAULT '' NOT NULL,
	"catering_image_media_id" uuid,
	"final_cta_title" text DEFAULT '' NOT NULL,
	"final_cta_body" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "home_content_singleton" CHECK ("home_content"."id" = 1),
	CONSTRAINT "home_primary_cta_pair" CHECK (("home_content"."hero_primary_cta_label" is null) = ("home_content"."hero_primary_cta_href" is null)),
	CONSTRAINT "home_secondary_cta_pair" CHECK (("home_content"."hero_secondary_cta_label" is null) = ("home_content"."hero_secondary_cta_href" is null))
);
--> statement-breakpoint
CREATE TABLE "home_trust_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"position" integer NOT NULL,
	"icon" text NOT NULL,
	"label" text NOT NULL,
	CONSTRAINT "home_trust_icon" CHECK ("home_trust_items"."icon" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length("home_trust_items"."icon") <= 40),
	CONSTRAINT "home_trust_label" CHECK (char_length("home_trust_items"."label") between 1 and 200)
);
--> statement-breakpoint
CREATE TABLE "media" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"storage_key" text NOT NULL,
	"url" text NOT NULL,
	"mime_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"blur_data_url" text DEFAULT '' NOT NULL,
	"alt" text DEFAULT '' NOT NULL,
	"uploaded_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "media_mime" CHECK ("media"."mime_type" in ('image/jpeg','image/png','image/webp','image/avif')),
	CONSTRAINT "media_size" CHECK ("media"."size_bytes" between 1 and 5242880),
	CONSTRAINT "media_dims" CHECK ("media"."width" > 0 and "media"."height" > 0),
	CONSTRAINT "media_alt_len" CHECK (char_length("media"."alt") <= 200 and char_length("media"."blur_data_url") <= 4000)
);
--> statement-breakpoint
CREATE TABLE "media_variants" (
	"media_id" uuid NOT NULL,
	"format" "image_format" NOT NULL,
	"width" integer NOT NULL,
	"url" text NOT NULL,
	CONSTRAINT "media_variants_media_id_format_width_pk" PRIMARY KEY("media_id","format","width"),
	CONSTRAINT "media_variants_width" CHECK ("media_variants"."width" > 0)
);
--> statement-breakpoint
CREATE TABLE "menu_item_images" (
	"menu_item_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"media_id" uuid NOT NULL,
	CONSTRAINT "menu_item_images_menu_item_id_position_pk" PRIMARY KEY("menu_item_id","position"),
	CONSTRAINT "menu_item_images_pos" CHECK ("menu_item_images"."position" >= 0 and "menu_item_images"."position" < 10)
);
--> statement-breakpoint
CREATE TABLE "menu_item_tags" (
	"menu_item_id" uuid NOT NULL,
	"tag_id" uuid NOT NULL,
	CONSTRAINT "menu_item_tags_menu_item_id_tag_id_pk" PRIMARY KEY("menu_item_id","tag_id")
);
--> statement-breakpoint
CREATE TABLE "menu_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"price_cents" bigint NOT NULL,
	"compare_at_price_cents" bigint,
	"category_id" uuid NOT NULL,
	"ingredients" text[] DEFAULT '{}'::text[] NOT NULL,
	"badge" text,
	"serves_min" integer,
	"serves_max" integer,
	"available" boolean DEFAULT true NOT NULL,
	"featured" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"order_count" integer DEFAULT 0 NOT NULL,
	"search" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('simple', coalesce(name, '')), 'A') || setweight(to_tsvector('simple', coalesce(description, '')), 'B')) STORED,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "menu_items_slug_fmt" CHECK ("menu_items"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length("menu_items"."slug") <= 120),
	CONSTRAINT "menu_items_name_len" CHECK (char_length("menu_items"."name") between 1 and 120 and char_length("menu_items"."description") <= 2000),
	CONSTRAINT "menu_items_price" CHECK ("menu_items"."price_cents" >= 0),
	CONSTRAINT "menu_items_compare" CHECK ("menu_items"."compare_at_price_cents" is null or "menu_items"."compare_at_price_cents" > "menu_items"."price_cents"),
	CONSTRAINT "menu_items_serves" CHECK (("menu_items"."serves_min" is null or "menu_items"."serves_min" between 1 and 100) and ("menu_items"."serves_max" is null or "menu_items"."serves_max" between 1 and 100) and ("menu_items"."serves_min" is null or "menu_items"."serves_max" is null or "menu_items"."serves_max" >= "menu_items"."serves_min")),
	CONSTRAINT "menu_items_ingredients" CHECK (cardinality("menu_items"."ingredients") <= 60),
	CONSTRAINT "menu_items_badge_len" CHECK ("menu_items"."badge" is null or char_length("menu_items"."badge") <= 30),
	CONSTRAINT "menu_items_order_count" CHECK ("menu_items"."order_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "order_items" (
	"order_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"dish_id" uuid NOT NULL,
	"name" text NOT NULL,
	"quantity" integer NOT NULL,
	"unit_price_cents" bigint NOT NULL,
	"line_total_cents" bigint NOT NULL,
	CONSTRAINT "order_items_order_id_position_pk" PRIMARY KEY("order_id","position"),
	CONSTRAINT "order_items_qty" CHECK ("order_items"."quantity" between 1 and 99),
	CONSTRAINT "order_items_money" CHECK ("order_items"."unit_price_cents" >= 0 and "order_items"."line_total_cents" = "order_items"."quantity" * "order_items"."unit_price_cents"),
	CONSTRAINT "order_items_position" CHECK ("order_items"."position" >= 0 and "order_items"."position" < 50)
);
--> statement-breakpoint
CREATE TABLE "order_status_history" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "order_status_history_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"order_id" uuid NOT NULL,
	"status" "order_status" NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"by_user_id" uuid,
	"note" text
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_number" text NOT NULL,
	"user_id" uuid,
	"guest_access_token_hash" text,
	"customer_name" text NOT NULL,
	"customer_email" text NOT NULL,
	"customer_phone" text NOT NULL,
	"fulfillment" "fulfillment_type" NOT NULL,
	"pickup_date" date,
	"pickup_start" text,
	"pickup_end" text,
	"delivery_line1" text,
	"delivery_line2" text,
	"delivery_city" text,
	"delivery_postal_code" text,
	"delivery_zone_name" text,
	"address_notes" text DEFAULT '' NOT NULL,
	"subtotal_cents" bigint NOT NULL,
	"delivery_fee_cents" bigint DEFAULT 0 NOT NULL,
	"tax_cents" bigint DEFAULT 0 NOT NULL,
	"total_cents" bigint NOT NULL,
	"tax_rate_bps" integer DEFAULT 0 NOT NULL,
	"tax_delivery_fee" boolean DEFAULT false NOT NULL,
	"currency" char(3) NOT NULL,
	"status" "order_status" DEFAULT 'pending' NOT NULL,
	"cancel_reason" text,
	"internal_notes" text DEFAULT '' NOT NULL,
	"source" "order_source" DEFAULT 'web' NOT NULL,
	"idempotency_key" text,
	"idempotency_request_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "orders_number_fmt" CHECK ("orders"."order_number" ~ '^GL-[0-9]{6,}$'),
	CONSTRAINT "orders_email_lower" CHECK ("orders"."customer_email" = lower("orders"."customer_email")),
	CONSTRAINT "orders_money" CHECK ("orders"."subtotal_cents" >= 0 and "orders"."delivery_fee_cents" >= 0 and "orders"."tax_cents" >= 0 and "orders"."total_cents" >= 0),
	CONSTRAINT "orders_total_adds_up" CHECK ("orders"."total_cents" = "orders"."subtotal_cents" + "orders"."delivery_fee_cents" + "orders"."tax_cents"),
	CONSTRAINT "orders_tax_rate" CHECK ("orders"."tax_rate_bps" between 0 and 10000),
	CONSTRAINT "orders_currency" CHECK ("orders"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "orders_pickup_shape" CHECK ("orders"."fulfillment" <> 'pickup' or ("orders"."pickup_date" is not null and "orders"."pickup_start" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and "orders"."pickup_end" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and "orders"."delivery_line1" is null and "orders"."delivery_line2" is null and "orders"."delivery_city" is null and "orders"."delivery_postal_code" is null and "orders"."delivery_zone_name" is null and "orders"."delivery_fee_cents" = 0)),
	CONSTRAINT "orders_delivery_shape" CHECK ("orders"."fulfillment" <> 'delivery' or ("orders"."pickup_date" is null and "orders"."pickup_start" is null and "orders"."pickup_end" is null and "orders"."delivery_line1" is not null and "orders"."delivery_city" is not null and "orders"."delivery_postal_code" is not null and "orders"."delivery_zone_name" is not null)),
	CONSTRAINT "orders_cancel_reason" CHECK ("orders"."status" <> 'cancelled' or char_length(coalesce("orders"."cancel_reason", '')) > 0),
	CONSTRAINT "orders_text_len" CHECK (char_length("orders"."customer_name") between 1 and 120 and char_length("orders"."customer_phone") between 1 and 40 and char_length("orders"."address_notes") <= 2000 and char_length("orders"."internal_notes") <= 2000)
);
--> statement-breakpoint
CREATE TABLE "services" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"slug" text NOT NULL,
	"summary" text NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"image_media_id" uuid,
	"published" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "services_slug_fmt" CHECK ("services"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length("services"."slug") <= 120),
	CONSTRAINT "services_len" CHECK (char_length("services"."title") between 1 and 120 and char_length("services"."summary") between 1 and 2000 and char_length("services"."body") <= 20000)
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"business_name" text NOT NULL,
	"logo_media_id" uuid,
	"currency" char(3) NOT NULL,
	"locale" text DEFAULT 'en-US' NOT NULL,
	"timezone" text NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"email" text DEFAULT '' NOT NULL,
	"address" text DEFAULT '' NOT NULL,
	"pickup_min_order_cents" bigint DEFAULT 0 NOT NULL,
	"tax_rate_bps" integer DEFAULT 0 NOT NULL,
	"tax_delivery_fee" boolean DEFAULT false NOT NULL,
	"slot_length_minutes" integer DEFAULT 30 NOT NULL,
	"lead_time_minutes" integer DEFAULT 60 NOT NULL,
	"days_ahead" integer DEFAULT 7 NOT NULL,
	"capacity_per_slot" integer DEFAULT 3 NOT NULL,
	"orders_open" boolean DEFAULT false NOT NULL,
	"closed_message" text DEFAULT '' NOT NULL,
	"banner_text" text DEFAULT '' NOT NULL,
	"banner_active" boolean DEFAULT false NOT NULL,
	"banner_tone" "banner_tone" DEFAULT 'info' NOT NULL,
	"seo_default_title" text DEFAULT '' NOT NULL,
	"seo_default_description" text DEFAULT '' NOT NULL,
	"seo_og_image_media_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "settings_singleton" CHECK ("settings"."id" = 1),
	CONSTRAINT "settings_name_len" CHECK (char_length("settings"."business_name") between 1 and 120),
	CONSTRAINT "settings_currency" CHECK ("settings"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "settings_email_lower" CHECK ("settings"."email" = lower("settings"."email")),
	CONSTRAINT "settings_money" CHECK ("settings"."pickup_min_order_cents" >= 0),
	CONSTRAINT "settings_tax" CHECK ("settings"."tax_rate_bps" between 0 and 10000),
	CONSTRAINT "settings_slots" CHECK ("settings"."slot_length_minutes" between 5 and 240 and "settings"."lead_time_minutes" between 0 and 10080 and "settings"."days_ahead" between 0 and 90 and "settings"."capacity_per_slot" between 1 and 1000),
	CONSTRAINT "settings_text_len" CHECK (char_length("settings"."phone") <= 40 and char_length("settings"."address") <= 200 and char_length("settings"."closed_message") <= 2000 and char_length("settings"."banner_text") <= 200 and char_length("settings"."seo_default_title") <= 70 and char_length("settings"."seo_default_description") <= 320)
);
--> statement-breakpoint
CREATE TABLE "settings_social_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"settings_id" smallint DEFAULT 1 NOT NULL,
	"platform" text NOT NULL,
	"url" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "settings_social_url" CHECK ("settings_social_links"."url" ~* '^https?://' and char_length("settings_social_links"."url") <= 2048),
	CONSTRAINT "settings_social_platform" CHECK (char_length("settings_social_links"."platform") between 1 and 60)
);
--> statement-breakpoint
CREATE TABLE "slot_usage" (
	"date" date NOT NULL,
	"start" text NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "slot_usage_date_start_pk" PRIMARY KEY("date","start"),
	CONSTRAINT "slot_usage_count" CHECK ("slot_usage"."count" >= 0),
	CONSTRAINT "slot_usage_start" CHECK ("slot_usage"."start" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
);
--> statement-breakpoint
CREATE TABLE "tags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"kind" "tag_kind" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tags_slug_fmt" CHECK ("tags"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length("tags"."slug") <= 120),
	CONSTRAINT "tags_name_len" CHECK (char_length("tags"."name") between 1 and 60)
);
--> statement-breakpoint
CREATE TABLE "testimonials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"quote" text NOT NULL,
	"author_name" text NOT NULL,
	"author_detail" text,
	"rating" integer,
	"avatar_media_id" uuid,
	"published" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "testimonials_rating" CHECK ("testimonials"."rating" is null or "testimonials"."rating" between 1 and 5),
	CONSTRAINT "testimonials_len" CHECK (char_length("testimonials"."quote") between 1 and 2000 and char_length("testimonials"."author_name") between 1 and 120)
);
--> statement-breakpoint
CREATE TABLE "user_addresses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"label" text NOT NULL,
	"line1" text NOT NULL,
	"line2" text,
	"city" text NOT NULL,
	"postal_code" text NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_addresses_len" CHECK (char_length("user_addresses"."label") <= 60 and char_length("user_addresses"."line1") <= 200 and char_length("user_addresses"."city") <= 120 and char_length("user_addresses"."postal_code") <= 20)
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"phone" text,
	"password_hash" text NOT NULL,
	"role" "user_role" DEFAULT 'customer' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"is_vip" boolean DEFAULT false NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"email_verification_token_hash" text,
	"email_verification_expires_at" timestamp with time zone,
	"password_reset_token_hash" text,
	"password_reset_expires_at" timestamp with time zone,
	"token_version" integer DEFAULT 0 NOT NULL,
	"notifications_seen_at" timestamp with time zone,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_lower" CHECK ("users"."email" = lower("users"."email")),
	CONSTRAINT "users_email_len" CHECK (char_length("users"."email") between 3 and 254),
	CONSTRAINT "users_name_len" CHECK (char_length("users"."name") between 1 and 120),
	CONSTRAINT "users_phone_len" CHECK ("users"."phone" is null or char_length("users"."phone") <= 40),
	CONSTRAINT "users_token_version" CHECK ("users"."token_version" >= 0)
);
--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_hours" ADD CONSTRAINT "business_hours_settings_id_settings_id_fk" FOREIGN KEY ("settings_id") REFERENCES "public"."settings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catering_replies" ADD CONSTRAINT "catering_replies_request_id_catering_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."catering_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catering_replies" ADD CONSTRAINT "catering_replies_by_user_id_users_id_fk" FOREIGN KEY ("by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "closures" ADD CONSTRAINT "closures_settings_id_settings_id_fk" FOREIGN KEY ("settings_id") REFERENCES "public"."settings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_replies" ADD CONSTRAINT "contact_replies_message_id_contact_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."contact_messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_replies" ADD CONSTRAINT "contact_replies_by_user_id_users_id_fk" FOREIGN KEY ("by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_zone_postal_codes" ADD CONSTRAINT "delivery_zone_postal_codes_zone_id_delivery_zones_id_fk" FOREIGN KEY ("zone_id") REFERENCES "public"."delivery_zones"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_zones" ADD CONSTRAINT "delivery_zones_settings_id_settings_id_fk" FOREIGN KEY ("settings_id") REFERENCES "public"."settings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "home_content" ADD CONSTRAINT "home_content_hero_image_media_id_media_id_fk" FOREIGN KEY ("hero_image_media_id") REFERENCES "public"."media"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "home_content" ADD CONSTRAINT "home_content_catering_image_media_id_media_id_fk" FOREIGN KEY ("catering_image_media_id") REFERENCES "public"."media"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media" ADD CONSTRAINT "media_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_variants" ADD CONSTRAINT "media_variants_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_item_images" ADD CONSTRAINT "menu_item_images_menu_item_id_menu_items_id_fk" FOREIGN KEY ("menu_item_id") REFERENCES "public"."menu_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_item_images" ADD CONSTRAINT "menu_item_images_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_item_tags" ADD CONSTRAINT "menu_item_tags_menu_item_id_menu_items_id_fk" FOREIGN KEY ("menu_item_id") REFERENCES "public"."menu_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_item_tags" ADD CONSTRAINT "menu_item_tags_tag_id_tags_id_fk" FOREIGN KEY ("tag_id") REFERENCES "public"."tags"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_items" ADD CONSTRAINT "menu_items_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_dish_id_menu_items_id_fk" FOREIGN KEY ("dish_id") REFERENCES "public"."menu_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_status_history" ADD CONSTRAINT "order_status_history_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_status_history" ADD CONSTRAINT "order_status_history_by_user_id_users_id_fk" FOREIGN KEY ("by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_image_media_id_media_id_fk" FOREIGN KEY ("image_media_id") REFERENCES "public"."media"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_logo_media_id_media_id_fk" FOREIGN KEY ("logo_media_id") REFERENCES "public"."media"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_seo_og_image_media_id_media_id_fk" FOREIGN KEY ("seo_og_image_media_id") REFERENCES "public"."media"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settings_social_links" ADD CONSTRAINT "settings_social_links_settings_id_settings_id_fk" FOREIGN KEY ("settings_id") REFERENCES "public"."settings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "testimonials" ADD CONSTRAINT "testimonials_avatar_media_id_media_id_fk" FOREIGN KEY ("avatar_media_id") REFERENCES "public"."media"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_addresses" ADD CONSTRAINT "user_addresses_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_created_idx" ON "audit_logs" USING btree ("created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "audit_actor_idx" ON "audit_logs" USING btree ("actor_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "audit_entity_idx" ON "audit_logs" USING btree ("entity_type","entity_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "audit_action_idx" ON "audit_logs" USING btree ("action","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "categories_slug_live_key" ON "categories" USING btree ("slug") WHERE "categories"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "categories_list_idx" ON "categories" USING btree ("deleted_at","is_active","sort_order");--> statement-breakpoint
CREATE INDEX "catering_replies_request_idx" ON "catering_replies" USING btree ("request_id","sent_at");--> statement-breakpoint
CREATE INDEX "catering_status_idx" ON "catering_requests" USING btree ("status","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "catering_event_idx" ON "catering_requests" USING btree ("event_date");--> statement-breakpoint
CREATE INDEX "contact_status_idx" ON "contact_messages" USING btree ("status","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "contact_replies_message_idx" ON "contact_replies" USING btree ("message_id","sent_at");--> statement-breakpoint
CREATE INDEX "delivery_zone_codes_zone_idx" ON "delivery_zone_postal_codes" USING btree ("zone_id");--> statement-breakpoint
CREATE UNIQUE INDEX "delivery_zones_name_key" ON "delivery_zones" USING btree (lower("name"));--> statement-breakpoint
CREATE INDEX "faqs_published_idx" ON "faqs" USING btree ("published","sort_order");--> statement-breakpoint
CREATE UNIQUE INDEX "home_blocks_kind_position_key" ON "home_blocks" USING btree ("kind","position");--> statement-breakpoint
CREATE UNIQUE INDEX "home_trust_position_key" ON "home_trust_items" USING btree ("position");--> statement-breakpoint
CREATE UNIQUE INDEX "media_storage_key_key" ON "media" USING btree ("storage_key");--> statement-breakpoint
CREATE INDEX "media_created_idx" ON "media" USING btree ("created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "menu_item_images_media_key" ON "menu_item_images" USING btree ("menu_item_id","media_id");--> statement-breakpoint
CREATE INDEX "menu_item_images_media_idx" ON "menu_item_images" USING btree ("media_id");--> statement-breakpoint
CREATE INDEX "menu_item_tags_tag_idx" ON "menu_item_tags" USING btree ("tag_id");--> statement-breakpoint
CREATE UNIQUE INDEX "menu_items_slug_live_key" ON "menu_items" USING btree ("slug") WHERE "menu_items"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "menu_items_category_sort_idx" ON "menu_items" USING btree ("category_id","sort_order");--> statement-breakpoint
CREATE INDEX "menu_items_available_idx" ON "menu_items" USING btree ("available") WHERE "menu_items"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "menu_items_featured_idx" ON "menu_items" USING btree ("featured","sort_order") WHERE "menu_items"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "menu_items_search_idx" ON "menu_items" USING gin ("search");--> statement-breakpoint
CREATE INDEX "order_items_dish_idx" ON "order_items" USING btree ("dish_id");--> statement-breakpoint
CREATE INDEX "order_status_history_order_idx" ON "order_status_history" USING btree ("order_id","at","id");--> statement-breakpoint
CREATE UNIQUE INDEX "orders_number_key" ON "orders" USING btree ("order_number");--> statement-breakpoint
CREATE UNIQUE INDEX "orders_idempotency_key" ON "orders" USING btree ("idempotency_key") WHERE "orders"."idempotency_key" is not null;--> statement-breakpoint
CREATE INDEX "orders_user_idx" ON "orders" USING btree ("user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "orders_email_idx" ON "orders" USING btree ("customer_email","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "orders_status_idx" ON "orders" USING btree ("status","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "orders_slot_idx" ON "orders" USING btree ("pickup_date","pickup_start");--> statement-breakpoint
CREATE INDEX "orders_created_idx" ON "orders" USING btree ("created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "services_slug_key" ON "services" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "services_published_idx" ON "services" USING btree ("published","sort_order");--> statement-breakpoint
CREATE UNIQUE INDEX "tags_kind_slug_key" ON "tags" USING btree ("kind","slug");--> statement-breakpoint
CREATE INDEX "testimonials_published_idx" ON "testimonials" USING btree ("published","sort_order");--> statement-breakpoint
CREATE INDEX "user_addresses_user_idx" ON "user_addresses" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_key" ON "users" USING btree ("email");--> statement-breakpoint
CREATE INDEX "users_role_active_idx" ON "users" USING btree ("role","is_active");--> statement-breakpoint
CREATE INDEX "users_created_idx" ON "users" USING btree ("created_at" DESC NULLS LAST);