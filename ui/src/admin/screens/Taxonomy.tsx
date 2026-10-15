import { AdminPage } from '@/admin/components';
import { useUrlState } from '@/admin/hooks';
import { CategoriesPanel } from '@/admin/menu/CategoriesPanel';
import { TagsPanel } from '@/admin/menu/TagsPanel';
import { Tabs } from '@/components/ui';

/** 'Categories & Tags'. The tab and the tag kind filter live in the URL. */
export default function Taxonomy() {
  const [f, setF] = useUrlState({ tab: 'categories', kind: '' });
  const tab = f.tab === 'tags' ? 'tags' : 'categories';
  return (
    <AdminPage title="Categories & Tags" description="Organise the menu into categories and label dishes with dietary tags and allergens.">
      <Tabs label="Categories and tags" value={tab} onValueChange={(t) => setF({ tab: t, ...(t === 'categories' ? { kind: '' } : {}) })} tabs={[
        { id: 'categories', label: 'Categories', content: <CategoriesPanel /> },
        { id: 'tags', label: 'Tags', content: <TagsPanel /> },
      ]} />
    </AdminPage>
  );
}
