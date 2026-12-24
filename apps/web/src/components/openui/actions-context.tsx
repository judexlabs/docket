import { createContext, type ReactNode, useContext } from 'react';

export interface DocketOpenUIActions {
  onPromoteKillCriterion?: (item: {
    code: string;
    severity: string;
    statement: string;
    status: string;
  }) => void;
  onFocusExhibit?: (exhibitId: string) => void;
}

const DocketOpenUIActionsContext = createContext<DocketOpenUIActions>({});

export function DocketOpenUIActionsProvider({
  value,
  children,
}: {
  value: DocketOpenUIActions;
  children: ReactNode;
}) {
  return (
    <DocketOpenUIActionsContext.Provider value={value}>
      {children}
    </DocketOpenUIActionsContext.Provider>
  );
}

export function useDocketOpenUIActions() {
  return useContext(DocketOpenUIActionsContext);
}
