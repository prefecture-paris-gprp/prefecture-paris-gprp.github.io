import { describe, expect, it } from 'vitest';
import { buildAction, faqReply, matchFaq, NO_ANSWER, redactRows, systemPrompt, type Faq } from './chatbot';

const FAQ: Faq[] = [
  { question: 'Comment consulter mes bulletins de paie ?', keywords: 'paie salaire bulletin', answer: 'Allez dans Mes bulletins.', link: '/mes-bulletins' },
  { question: 'Où signer mon contrat ?', keywords: 'contrat signer signature', answer: 'Ouvrez Mes contrats.', link: '/mes-contrats' },
];

describe('assistant', () => {
  it('trouve la réponse la plus proche, accents et pluriels compris', () => {
    expect(matchFaq('Je veux voir mon salaire et mes bulletins', FAQ)?.link).toBe('/mes-bulletins');
    expect(matchFaq('où est la SIGNATURE des contrats ?', FAQ)?.link).toBe('/mes-contrats');
  });
  it('ne répond pas au hasard', () => {
    expect(matchFaq('bonjour', FAQ)).toBeNull();
    expect(faqReply('quelle est la météo ?', FAQ)).toBe(NO_ANSWER);
  });
  it('ajoute le lien de la page', () => {
    expect(faqReply('signer contrat', FAQ)).toContain('/mes-contrats');
  });
  it('la consigne interdit les données personnelles et reprend les réponses validées', () => {
    const p = systemPrompt(FAQ);
    expect(p).toContain('droits de l\'utilisateur');
    expect(p).toContain('Ouvrez Mes contrats.');
  });
  it('retire les identifiants réels et fichiers avant l’envoi', () => {
    const { rows } = redactRows([{ rp_name: 'Jean DUPONT', discord_id: '123', email: 'a@b.c', photo_path: 'x.png', legacy_id: 'L1', note: null, company_id: 'c1' }]);
    expect(rows).toEqual([{ rp_name: 'Jean DUPONT', company_id: 'c1' }]);
  });
  it('coupe les réponses trop longues', () => {
    const r = redactRows(Array.from({ length: 100 }, (_, i) => ({ name: `Entreprise ${i}`, description: 'x'.repeat(2000) })), 5000);
    expect(r.tronque).toBe(true);
    expect(r.rows.length).toBeLessThan(10);
  });
});

describe('actions proposées par l’assistant', () => {
  const me = { name: 'Jean', profile_id: '11111111-1111-4111-8111-111111111111', agent_id: '22222222-2222-4222-8222-222222222222', grade: null, service: null };
  const other = '33333333-3333-4333-8333-333333333333';
  it('ouvrir une page : chemin interne uniquement', () => {
    expect(buildAction({ type: 'ouvrir_page', chemin: '/mes-contrats' })).toMatchObject({ params: { chemin: '/mes-contrats' } });
    expect(buildAction({ type: 'ouvrir_page', chemin: 'https://exemple.com' })).toHaveProperty('erreur');
    expect(buildAction({ type: 'ouvrir_page', chemin: '//exemple.com' })).toHaveProperty('erreur');
  });
  it('écrire à la Préfecture : service vérifié, détails = paramètres', () => {
    expect(buildAction({ type: 'contacter_prefecture', objet: 'ab', message: 'x' })).toHaveProperty('erreur');
    expect(buildAction({ type: 'contacter_prefecture', objet: 'Permis', message: 'Bonjour', service_id: other })).toHaveProperty('erreur');
    const a = buildAction({ type: 'contacter_prefecture', objet: 'Permis', message: 'Bonjour', service_id: other }, { service: 'Accueil' });
    expect(a).toMatchObject({ params: { service_id: other, objet: 'Permis', message: 'Bonjour' }, details: [['Destinataire', 'Accueil'], ['Objet', 'Permis'], ['Message', 'Bonjour']] });
  });
  it('tâche : pour soi par défaut, autre personne vérifiée', () => {
    expect(buildAction({ type: 'creer_tache', titre: 'Rapport', echeance: '2026-12-20', priorite: 'bidon' }, { me })).toMatchObject({
      params: { personne_id: me.profile_id, priorite: 'normale', echeance: '2026-12-20' } });
    expect(buildAction({ type: 'creer_tache', titre: 'Rapport', personne_id: other }, { me })).toHaveProperty('erreur');
    expect(buildAction({ type: 'creer_tache', titre: 'Rapport', personne_id: other }, { me, personne: 'Paul' })).toMatchObject({ details: [['Pour', 'Paul'], ['Tâche', 'Rapport'], ['Priorité', 'normale']] });
  });
  it('message interne et indisponibilité', () => {
    expect(buildAction({ type: 'envoyer_message', personne_id: other, message: 'Salut' }, { me })).toHaveProperty('erreur');
    expect(buildAction({ type: 'envoyer_message', personne_id: other, message: 'Salut' }, { me, personne: 'Paul' })).toMatchObject({ titre: 'Envoyer un message à Paul' });
    expect(buildAction({ type: 'declarer_indisponibilite', debut: '2026-12-20T10:00', fin: '2026-12-20T09:00' }, { me })).toHaveProperty('erreur');
    expect(buildAction({ type: 'declarer_indisponibilite', debut: '2026-12-20T10:00', fin: '2026-12-21T09:00', nature: 'conge' }, { me })).toMatchObject({
      params: { agent_id: me.agent_id, nature: 'conge' }, titre: 'Déclarer un congé du 20/12/2026 à 10 h 00 au 21/12/2026 à 09 h 00' });
    expect(buildAction({ type: 'declarer_indisponibilite', debut: '2026-12-20T10:00', fin: '2026-12-21T09:00' }, { me: { ...me, agent_id: null } })).toHaveProperty('erreur');
    expect(buildAction({ type: 'supprimer_tout' })).toHaveProperty('erreur');
  });
  it('la consigne explique les propositions', () => {
    expect(systemPrompt([])).toContain('proposer_action');
    expect(systemPrompt([])).not.toContain('Tu ne peux effectuer aucune action');
  });
});
