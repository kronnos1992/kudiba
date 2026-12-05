import React from 'react';
import { Sidebar, ModuleKey } from './Sidebar';
import { Header } from './Header';

interface AppLayoutProps {
  activeModule: ModuleKey;
  onSelectModule: (module: ModuleKey) => void;
  children: React.ReactNode;
}

export const AppLayout: React.FC<AppLayoutProps> = ({
  activeModule,
  onSelectModule,
  children,
}) => {
  return (
    <div className="flex h-dvh min-h-0 w-full overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors">
      <Sidebar activeModule={activeModule} onSelectModule={onSelectModule} />
      <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
        <Header />
        <main className="min-h-0 min-w-0 w-full flex-1 overflow-auto">
          <div className="mx-auto w-full min-w-0 max-w-[1600px] p-3 sm:p-5 lg:p-6">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
};
