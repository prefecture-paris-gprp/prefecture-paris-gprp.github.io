-- 0123 — Droits de lecture oubliés (filtrés par les politiques RLS) :
-- rétentions de permis et analyses IA des déclarations.
grant select on public.permis_retentions to authenticated;
grant select on public.declaration_ai_reviews to authenticated;
