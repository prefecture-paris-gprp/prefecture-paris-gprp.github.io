-- Droits de lecture manquants en production : la lecture reste filtrée par RLS.
-- Sans eux, « Bulletins hebdo » et « Démarches » affichaient « Chargement impossible ».
grant select on public.association_bulletins to authenticated;
grant select on public.citizen_demarches, public.citizen_demarche_messages to authenticated;
revoke insert, update, delete, truncate on public.association_bulletins, public.citizen_demarches, public.citizen_demarche_messages from anon, authenticated;
