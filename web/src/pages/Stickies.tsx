import { Plus, StickyNote } from 'lucide-react';
import { useState } from 'react';
import { PageHeader } from '../components/common.tsx';
import { StickyBoard, useNewSticky } from '../components/stickies.tsx';
import { Button } from '../components/ui/button.tsx';

export default function Stickies() {
  const [fresh, setFresh] = useState<string | null>(null);
  const create = useNewSticky((s) => setFresh(s.id));
  return (
    <>
      <PageHeader
        title={
          <>
            <StickyNote aria-hidden /> Post-it
          </>
        }
        actions={
          <Button variant="primary" size="sm" icon={Plus} loading={create.isPending} onClick={() => create.mutate(undefined)}>
            Nouveau post-it
          </Button>
        }
      />
      <div className="panel-scroll">
        <div className="page">
          <p className="muted mb-4">Des petites listes à cocher, partagées avec tout le studio.</p>
          <StickyBoard focus={fresh} />
        </div>
      </div>
    </>
  );
}
