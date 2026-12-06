CREATE TABLE public.customers (
    id integer PRIMARY KEY,
    secret text DEFAULT 'sentinel-default'
);
INSERT INTO public.customers VALUES (1, 'sentinel-row');
COMMENT ON TABLE public.customers IS 'sentinel-comment';
CREATE TABLE public.orders (
    id integer PRIMARY KEY,
    customer_id integer NOT NULL REFERENCES public.customers(id),
    external_id text
);
CREATE UNIQUE INDEX orders_external ON public.orders(external_id) INCLUDE (customer_id);
CREATE INDEX orders_expression ON public.orders ((external_id || 'sentinel-index'))
    WHERE external_id <> 'sentinel-predicate';
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers FORCE ROW LEVEL SECURITY;
CREATE POLICY owners ON public.customers FOR SELECT TO PUBLIC USING (secret <> 'sentinel-policy');
CREATE FUNCTION public.trigger_fixture() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE NOTICE 'sentinel-body';
    RETURN NEW;
END;
$$;
CREATE TRIGGER fixture BEFORE INSERT ON public.customers
    FOR EACH ROW EXECUTE FUNCTION public.trigger_fixture('sentinel-trigger');
CREATE SCHEMA vault;
CREATE TABLE vault.secrets (value text);
INSERT INTO vault.secrets VALUES ('sentinel-vault');
CREATE PUBLICATION supabase_realtime FOR TABLE public.orders;
