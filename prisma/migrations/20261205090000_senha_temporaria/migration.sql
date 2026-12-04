-- Item 2: senha temporária definida por Gestor/Administrador, com troca obrigatória no próximo acesso (migration só aditiva)
ALTER TABLE "Usuario" ADD COLUMN "trocarSenhaObrigatoria" BOOLEAN NOT NULL DEFAULT false;
