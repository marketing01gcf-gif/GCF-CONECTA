import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ErroApi } from './lib/api';
import { ProvedorAuth } from './auth/AuthContext';
import { ProvedorToast } from './components/ui';
import { App } from './App';
import { LimiteErro } from './components/TelasSistema';
import './index.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 20_000,
      refetchOnWindowFocus: false,
      retry: (tentativas, erro) => (erro instanceof ErroApi ? erro.status >= 500 || erro.status === 0 : true) && tentativas < 2,
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LimiteErro>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <ProvedorToast>
            <ProvedorAuth>
              <App />
            </ProvedorAuth>
          </ProvedorToast>
        </BrowserRouter>
      </QueryClientProvider>
    </LimiteErro>
  </StrictMode>,
);
