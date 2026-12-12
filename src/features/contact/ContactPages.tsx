import { PageHeader } from '@/components/ui/Card';
import { Heading } from '@/features/citizen/CitizenPages';
import { ContactSpace } from './ContactSpace';

/** Espace citoyen public : /citoyens/contact. */
export function CitizenContactPage() {
  return (
    <>
      <Heading title="Contacter la Préfecture" subtitle="Écrivez à un service de la Préfecture de Police ou demandez un rendez-vous, et suivez les réponses." />
      <ContactSpace loginRedirect="/citoyens/contact" />
    </>
  );
}

/** Intranet (entreprises, services publics, tout compte) : /contact. */
export function ContactPage() {
  return (
    <>
      <PageHeader eyebrow="Contact" title="Contacter la Préfecture" subtitle="Messages et rendez-vous, en votre nom ou au nom de votre entreprise ou service public." />
      <ContactSpace loginRedirect="/contact" />
    </>
  );
}
