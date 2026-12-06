import { describe, expect, it } from 'vitest';
import { faqReply, matchFaq, NO_ANSWER, redactRows, systemPrompt, type Faq } from './chatbot';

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
