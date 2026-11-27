import { Compass } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PageHeader } from '../components/common.tsx';
import { EmptyState } from '../components/ui/display.tsx';

export default function NotFound() {
  return (
    <>
      <PageHeader title="Page introuvable" />
      <div className="panel-scroll">
        <EmptyState
          icon={Compass}
          title="Cette page n'existe pas"
          text="Le lien est peut-être incomplet, ou l'élément a été supprimé."
          actions={
            <Link to="/" className="btn btn-secondary">
              Retour au tableau de bord
            </Link>
          }
        />
      </div>
    </>
  );
}
