'use client';

import {
  SearchDialog,
  SearchDialogClose,
  SearchDialogContent,
  SearchDialogFooter,
  SearchDialogHeader,
  SearchDialogIcon,
  SearchDialogInput,
  SearchDialogList,
  SearchDialogOverlay,
  type SharedProps,
} from 'fumadocs-ui/components/dialog/search';
import { useDocsSearch } from 'fumadocs-core/search/client';

/**
 * The docs search box. Queries `/api/search` (app/api/search/route.ts), which
 * searches the documentation on the server. Free, no external service.
 */
export default function CustomSearchDialog(props: SharedProps) {
  const { search, setSearch, query } = useDocsSearch({
    type: 'fetch',
    api: '/api/search',
  });

  return (
    <SearchDialog
      search={search}
      onSearchChange={setSearch}
      isLoading={query.isLoading}
      {...props}
    >
      <SearchDialogOverlay />
      <SearchDialogContent>
        <SearchDialogHeader>
          <SearchDialogIcon />
          <SearchDialogInput />
          <SearchDialogClose />
        </SearchDialogHeader>
        {query.error ? (
          <p role="alert" className="p-4 text-center text-sm text-fd-muted-foreground">
            Search is unavailable right now. Please try again in a moment.
          </p>
        ) : (
          <SearchDialogList items={query.data !== 'empty' ? query.data : null} />
        )}
        <SearchDialogFooter />
      </SearchDialogContent>
    </SearchDialog>
  );
}
