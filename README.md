# 🔵 BLUCONTROL
### Gestão, Conferência e Inteligência Operacional

O **BLUCONTROL** é uma solução web desenvolvida para otimizar processos de gestão e conferência de estoque, integrando ferramentas de consulta, monitoramento, controle de divergências e análise operacional.

O sistema centraliza informações e oferece recursos para tornar as operações mais organizadas, rastreáveis e eficientes, conectando dados de estoque às atividades realizadas pelas equipes.

---

## 🎯 Objetivo do projeto

Desenvolver uma plataforma que facilite o controle operacional, reduza inconsistências nos processos de conferência e proporcione maior visibilidade sobre os indicadores e movimentações de estoque.

## ⚙️ Funcionalidades

- **Conferência de estoque:** controle de inventários por listas, sessões e produtos.
- **Leitura de códigos de barras:** bipagem por leitor ou câmera do dispositivo.
- **Gestão de divergências:** identificação, revisão e acompanhamento de inconsistências.
- **Consulta de livros (TCL):** pesquisa de produtos, preços, disponibilidade e localização.
- **Controle de furos:** registro e acompanhamento de diferenças entre estoque físico e sistema.
- **Catálogo Dauer:** importação, atualização e versionamento de informações de estoque.
- **Relatórios:** geração e exportação de dados em Excel e PDF.
- **Auditoria:** histórico de operações e registros de atividades.
- **Gestão de usuários:** autenticação e controle de permissões por perfil.
- **Monitoramento operacional:** acompanhamento de atividades, tempo de execução e produtividade.

## 🛠️ Tecnologias utilizadas

| Tecnologia | Aplicação |
|---|---|
| HTML5 | Estrutura da aplicação |
| CSS3 | Estilização e interface |
| JavaScript | Lógica e funcionalidades |
| Firebase Authentication | Autenticação de usuários |
| Cloud Firestore | Banco de dados em tempo real |
| IndexedDB | Armazenamento local e fila de leituras |
| Vercel | Hospedagem e funções de API |
| PWA | Experiência de aplicação instalável |
| ExcelJS / SheetJS | Manipulação de planilhas |
| jsPDF | Geração de relatórios PDF |
| ZXing | Leitura de códigos de barras |

## 🏗️ Estrutura do projeto

```text
BLUCONTROL/
│
├── index.html
├── app.css
├── firebase.json
├── LEIA-ME.md
├── MODERNIZACAO.md
├── vercel.json
├── firestore.indexes.json
│
├── api/
│   ├── livro.js
│   └── similares.js
│
├── public/
│   ├── assets/
│   │   ├── fonts/
│   │   ├── icon/
│   │   └── images/
│   │
│   ├── manifest.webmanifest
│   └── sw.js
│
├── src/
│   │
│   ├── core/
│   │   ├── acesso/
│   │   │   └── acesso.js
│   │   │
│   │   ├── dados/
│   │   │   └── dados.js
│   │   │
│   │   ├── firebase/
│   │   │   └── firestore.rules
│   │   │
│   │   └── app/
│   │       └── app.js
│   │
│   ├── features/
│   │   │
│   │   ├── conferencia/
│   │   │   ├── camera-bipe.js
│   │   │   ├── consultas-conferencia.js
│   │   │   ├── leitor-dauer.js
│   │   │   └── continuidade.js
│   │   │
│   │   ├── catalogo/
│   │   │   └── catalogo-dauer.js
│   │   │
│   │   ├── divergencias/
│   │   │   └── furos.js
│   │   │
│   │   ├── revisao/
│   │   │   └── revisao.js
│   │   │
│   │   ├── listas/
│   │   │   └── administrar-listas.js
│   │   │
│   │   ├── relatorios/
│   │   │   └── relatorios.js
│   │   │
│   │   └── tcl/
│   │       ├── ficha-tcl.js
│   │       ├── tcl-filtros.js
│   │       └── rascunho-dauer.js
│   │
│   ├── shared/
│   │   ├── isbn.js
│   │   ├── recursos.js
│   │   └── tema.js
│   │
│   └── server/
├── scripts/
└── vendor/
```

## 🔐 Segurança e controle de acesso

O BLUCONTROL utiliza autenticação individual e controle de permissões para organizar o acesso às funcionalidades.

Os perfis disponíveis são:

- **Operador:** execução de atividades operacionais e registros de conferência.
- **Supervisor:** gerenciamento de listas, importações e revisão de divergências.
- **Administrador:** gerenciamento de acessos, configurações e operações administrativas.

As regras de segurança do Firestore controlam as permissões de leitura e gravação dos dados.

## Ativação na Vercel

1. Em **Add New → Project**, importe `PatryckDiasDelfes/BluControl`. Se já houver um projeto Vercel, confira a conexão em **Settings → Git**.
2. Use a raiz do repositório em **Root Directory**. A configuração versionada em `vercel.json` usa o preset **Other**, o build `node scripts/build.cjs` e a saída `dist`. Pelo Git, a branch `correcoes-publicacao-e-tcl` pode ser validada em **Preview** antes da publicação na branch de produção.
3. No Firebase, habilite o login por e-mail e senha e confirme que as contas têm perfis ativos no Firestore. Para um banco compartilhado, preserve as regras e índices de outros aplicativos. Na raiz do repositório, publique a configuração e aguarde os índices ficarem ativos:

   ```bash
   firebase deploy --only firestore:rules,firestore:indexes --project conferencia-blu
   ```

   Se usar outro projeto Firebase, atualize a configuração em `src/core/app/app.js`, use o ID correspondente no comando e defina `BLULIVRO_FIREBASE_PROJECT_ID` na Vercel.

4. Na Vercel, abra **Settings → Environment Variables** e selecione o ambiente em que a variável será usada (**Preview** ou **Production**). Mantenha as chaves como variáveis do servidor.

   | Variável | Uso |
   | --- | --- |
   | `OPENAI_API_KEY` | Ativa a ordenação por IA em **TCL → Encontrar livros parecidos**. A busca do catálogo funciona sem a chave. |
   | `BLULIVRO_OPENAI_MODEL` | Opcional. O padrão é `gpt-4.1-mini`. |
   | `GOOGLE_BOOKS_API_KEY` | Opcional. Usa a cota do seu projeto no Google Books. |
   | `ISBNDB_API_KEY` | Opcional. Habilita a fonte ISBNdb para contas com acesso. |

5. Depois de salvar as variáveis, abra **Deployments** e use **Redeploy** no ambiente correspondente. No endereço gerado, faça login, consulte um ISBN e abra **Encontrar livros parecidos**. Quando o modelo reordena as sugestões, o painel mostra **Sugestões ordenadas com IA**.

## Leitura consecutiva no TCL

Com um leitor configurado para enviar **Enter** ao fim de cada leitura, bipe no campo de busca do TCL. A ficha abre com **Próximo ISBN ou código** em foco. Bipe de novo para atualizar a ficha na mesma janela. Se dois ISBNs válidos acabarem no mesmo campo, o TCL usa o último. Em um teclado de celular, a busca principal continua disponível para digitação manual.

## 📱 Aplicação

O sistema possui suporte a dispositivos móveis, instalação como Progressive Web App (PWA) e leitura de códigos de barras pela câmera, mediante suporte do navegador e conexão HTTPS.

## 📌 Status do projeto

Projeto em desenvolvimento e evolução contínua, com foco na modernização dos processos operacionais, segurança dos dados e melhoria da experiência dos usuários.

---

**BLUCONTROL** — Tecnologia, controle e eficiência para operações mais inteligentes.
