-- Hand-written part of the schema: things Drizzle cannot express. Keep in sync with docs/DATABASE.md.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
--> statement-breakpoint
CREATE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER users_set_updated_at BEFORE UPDATE ON "users" FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER user_addresses_set_updated_at BEFORE UPDATE ON "user_addresses" FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER categories_set_updated_at BEFORE UPDATE ON "categories" FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER tags_set_updated_at BEFORE UPDATE ON "tags" FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER media_set_updated_at BEFORE UPDATE ON "media" FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER menu_items_set_updated_at BEFORE UPDATE ON "menu_items" FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER orders_set_updated_at BEFORE UPDATE ON "orders" FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER slot_usage_set_updated_at BEFORE UPDATE ON "slot_usage" FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER catering_requests_set_updated_at BEFORE UPDATE ON "catering_requests" FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER contact_messages_set_updated_at BEFORE UPDATE ON "contact_messages" FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER settings_set_updated_at BEFORE UPDATE ON "settings" FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER home_content_set_updated_at BEFORE UPDATE ON "home_content" FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER testimonials_set_updated_at BEFORE UPDATE ON "testimonials" FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER faqs_set_updated_at BEFORE UPDATE ON "faqs" FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER services_set_updated_at BEFORE UPDATE ON "services" FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE FUNCTION audit_logs_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- The one permitted change: the ON DELETE SET NULL cascade that detaches an entry from a deleted user (the email snapshot stays).
  IF TG_OP = 'UPDATE' AND OLD.actor_id IS NOT NULL AND NEW.actor_id IS NULL AND (to_jsonb(NEW) - 'actor_id') = (to_jsonb(OLD) - 'actor_id') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'audit_logs is insert-only (% is not allowed)', TG_OP USING ERRCODE = 'restrict_violation';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER audit_logs_no_update BEFORE UPDATE OR DELETE ON "audit_logs" FOR EACH ROW EXECUTE FUNCTION audit_logs_immutable();
--> statement-breakpoint
CREATE SEQUENCE order_number_seq AS bigint START WITH 1 INCREMENT BY 1 MINVALUE 1;
--> statement-breakpoint
-- Admin search over order number, customer name, email and phone: ILIKE '%q%' on exactly this expression uses the index.
CREATE INDEX orders_search_trgm_idx ON "orders" USING gin ((lower(order_number || ' ' || customer_name || ' ' || customer_email || ' ' || customer_phone)) gin_trgm_ops);
--> statement-breakpoint
-- Customer search (registered users).
CREATE INDEX users_search_trgm_idx ON "users" USING gin ((lower(name || ' ' || email || ' ' || coalesce(phone, ''))) gin_trgm_ops);
--> statement-breakpoint
CREATE FUNCTION orders_number_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.order_number IS DISTINCT FROM OLD.order_number THEN
    RAISE EXCEPTION 'orders.order_number is immutable' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER orders_number_no_change BEFORE UPDATE OF order_number ON "orders" FOR EACH ROW EXECUTE FUNCTION orders_number_immutable();
