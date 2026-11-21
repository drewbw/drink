-- Optional national flag beside your name (off by default).
alter table public.profiles add column if not exists show_flag boolean not null default false;
alter table public.profiles add column if not exists country_code text;
alter table public.profiles drop constraint if exists profiles_country_code_check;
alter table public.profiles add constraint profiles_country_code_check check (country_code is null or country_code ~ '^[A-Z]{2}$');
grant select (show_flag, country_code), update (show_flag, country_code) on public.profiles to authenticated;
