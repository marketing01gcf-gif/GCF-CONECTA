import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ErroApi, reportarErroTela } from './lib/api';
import { ProvedorAuth } from './auth/AuthContext';
import { ProvedorToast } from './components/ui';
import { App } from './App';
import { LimiteErro } from './components/TelasSistema';
// Plus Jakarta Sans, embutida no projeto (D327): nada vem de fora
import '@fontsource-variable/plus-jakarta-sans';
import './index.css';
// Tema claro/escuro escolhido (aplicado antes por /tema-inicial.js; aqui acompanha o sistema e outras abas)
import './lib/preferenciaTema';

// Bloco 9: erros inesperados do navegador vão para o registro da /saude (a tela continua com mensagens em português)
window.addEventListener('error', (e) => reportarErroTela(e.error ?? e.message));
window.addEventListener('unhandledrejection', (e) => {
  if (!(e.reason instanceof ErroApi)) reportarErroTela(e.reason);
});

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
