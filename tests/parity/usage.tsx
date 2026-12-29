// Shared code as a product library writes it, against the contract only.
// It must compile; reading what RN cannot provide must not.
import { useState } from 'react';

import {
  Button,
  Card,
  CurrencyDollarIconSolid,
  Input,
  SearchInput,
  Table,
  Text,
} from '../../src/components/contract';
import {
  FontSize,
  GlobalSettingsPage,
  Theme,
  useSetPageConfig,
} from '../../src/building_blocks/contract';

export function SharedForm({ onSave }: { onSave: (name: string) => void }) {
  const [name, setName] = useState('');
  const [query, setQuery] = useState('');
  return (
    <Card className='p-4'>
      <Input
        value={name}
        placeholder='Name'
        onChange={e => setName(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter') onSave(e.currentTarget.value);
        }}
        onBlur={e => setName(e.currentTarget.value.trim())}
      />
      <SearchInput value={query} onChange={setQuery} />
      <Button
        variant='primary'
        onClick={e => {
          e.stopPropagation();
          if (e.shiftKey) return;
          onSave(name);
        }}
      >
        Save
      </Button>
      <Button
        // @ts-expect-error a DOM element: not something RN can provide
        onClick={e => e.currentTarget.getBoundingClientRect()}
      >
        Measure
      </Button>
    </Card>
  );
}

// An app's settings page from the building blocks, written once.
export function SharedSettings({
  theme,
  onThemeChange,
}: {
  theme: Theme;
  onThemeChange: (theme: Theme) => void;
}) {
  useSetPageConfig({ maxWidth: 'full', contentPadding: 'none' });
  return (
    <GlobalSettingsPage
      theme={theme}
      fontSize={FontSize.MEDIUM}
      onThemeChange={onThemeChange}
      onFontSizeChange={() => {}}
      detailMaxWidth={720}
      // @ts-expect-error web-only: RN draws no paint-brush icon set here
      additionalSections={[]}
    />
  );
}

// A generic component keeps the row type: an interface row (no index
// signature) fits, and render/keyExtractor see its fields.
interface Purchase {
  id: string;
  credits: number;
}

export function SharedHistory({ rows }: { rows: Purchase[] }) {
  return (
    <Table
      aria-label='Purchases'
      data={rows}
      keyExtractor={row => row.id}
      columns={[
        {
          key: 'credits',
          label: 'Credits',
          render: row => row.credits.toFixed(0),
        },
        {
          key: 'id',
          label: 'Id',
          // @ts-expect-error not a field of Purchase
          render: row => row.missing,
        },
      ]}
    />
  );
}

export function SharedBalance({ balance }: { balance?: number }) {
  return balance === undefined ? (
    <Text role='status' aria-label='Loading balance'>
      ...
    </Text>
  ) : (
    <Text>
      <CurrencyDollarIconSolid aria-hidden className='h-3.5 w-3.5' />
      {balance}
    </Text>
  );
}
