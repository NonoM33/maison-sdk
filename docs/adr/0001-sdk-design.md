# ADR 0001 — `@maison/sdk` design

**Date**: 2026-05-18
**Statut**: Accepté

## Contexte

La plateforme Maison sert N frontends clients (100 % custom UI) avec **un seul backend
mutualisé** (`maison-core`). Chaque frontend doit consommer le backend sans dupliquer la
logique business (validation, mapping d'erreurs, retries…), sinon la promesse de
"feature shippée une fois → tous les clients en bénéficient" tombe.

## Décisions

### 1. Un seul entry point

`createMaisonClient(options)` retourne un `MaisonClient` avec une sous-API par feature
(`client.concierge`, `client.catalog`, …). Le consumer importe **une seule chose** :

```ts
import { createMaisonClient } from "@maison/sdk";
```

Pas de barrel-export par feature (`@maison/sdk/concierge`) — sauf si tree-shaking devient
un problème mesuré. Pour l'instant, ESM + named exports suffisent à Vite/Astro/Bun pour
tree-shaker correctement.

### 2. Framework-agnostic

Le SDK n'a **aucune dépendance React/Astro/Vue/Solid**. Il fonctionne dans :
- Astro endpoints (server-side)
- Composants React/Solid/Svelte (client-side)
- Node/Bun scripts
- Tests Vitest/Bun

Si un consumer veut un widget UI clé-en-main (genre le concierge Marie de fwurtz), il
vivra dans `@maison/blocks` (paquet séparé, optionnel), pas dans le SDK.

### 3. Erreurs typées exhaustives

Toute exception levée par le SDK étend `MaisonError`. Subclasses :
- `MaisonNetworkError` (jamais atteint le serveur)
  - `MaisonTimeoutError` (timeoutMs dépassé)
- `MaisonApiError` (réponse non-2xx)
  - `MaisonValidationError` (400)
  - `MaisonForbiddenError` (403)
  - `MaisonNotFoundError` (404)

**Conséquence** : le consumer fait **un seul `try/catch`** au boundary et discrimine via
`instanceof`. Pas de `Error.message` magique, pas de `.code === "ENOTFOUND"` à parser.

### 4. Retries opt-out, pas opt-in

Par défaut, retries automatiques sur erreurs transitoires (network, 5xx, 429) avec
exponential backoff (200ms × 2^n). Le consumer peut désactiver via `retries: 0`.

**Pourquoi** : 95 % des consumers veulent du retry. Mettre `retries: 2` par défaut évite
qu'un développeur oublie et qu'un blip réseau casse une démo.

### 5. Validation côté SDK ET côté backend

Le SDK valide les inputs (longueurs, non-vides) **avant** d'envoyer la requête. Le
backend revalide systématiquement (Zod).

Double validation = double sécurité :
- Côté SDK : feedback immédiat au développeur (TypeError au lieu d'un round-trip)
- Côté backend : pas de fuite si quelqu'un appelle l'API sans passer par le SDK

### 6. Tenant resolution via header explicite

Le SDK envoie systématiquement `X-Maison-Tenant: <slug>`. Le backend lit ce header en
priorité, avec fallback sur le Host (extraction du subdomain).

**Pourquoi pas que le Host** : un frontend client peut être servi depuis n'importe quel
domaine (custom domain, sslip.io provisoire, localhost). Reposer sur le subdomain seul
est fragile. Le header est explicite, debug-friendly, et fonctionne en local.

### 7. Coverage cible ≥ 95 %

`bun test --coverage` doit afficher ≥ 95 % de couverture lignes ET fonctions à chaque
commit. Le SDK est consommé par tous les clients ; un bug ici se propage partout. Coût
de bug en prod ≫ coût d'un test.

### 8. Aucune dépendance runtime

Le SDK n'a aucune `dependencies` dans son `package.json` — uniquement des `devDependencies`.
Bun, le runtime cible (browser, Node 22+, Bun, Deno), expose déjà `fetch`, `AbortController`,
`Headers`, `Response`. Pas besoin de polyfill.

**Conséquence** : install ultra-rapide chez les clients, surface d'attaque dépendances
nulle, audit trivial.

### 9. Versioning et propagation

Semver strict. Renovate self-hosted ouvre une MR sur chaque `client-*` repo à chaque
release :
- `patch` / `minor` : auto-merged après CI verte
- `major` : revue manuelle obligatoire, CHANGELOG.md décrit la migration

Une `major` doit être rarissime. Préférer une feature flag dans `maison-core` à un
breaking change SDK.

## Conséquences

### Positives

- Discipline claire : logique business → SDK, pas dans les frontends clients.
- Un seul endroit à mettre à jour pour bumper une feature chez tous les clients.
- Erreurs typées exhaustives = onboarding consumer ultra-rapide.

### Négatives

- Coût initial : faut maintenir un repo dédié + CI + publication.
- Risque de couplage : si un changement backend "innocent" casse le SDK, tous les clients
  cassent. Mitigation : tests d'intégration du SDK contre `maison-core` en staging avant
  prod.

### Risques

- **Drift entre SDK et backend** : les types côté SDK et côté backend (Drizzle/Zod) sont
  écrits deux fois. À long terme, générer les types backend → SDK depuis OpenAPI ou Zod
  schemas serait propre. Pour l'instant, on accepte la duplication.
- **Sur-engineering au démarrage** : on a 1 feature (concierge). On a déjà beaucoup
  d'abstraction (HttpClient + Errors + entry point). Justifié dès la 2e feature, mais on
  reste vigilant à ne pas ajouter des couches "au cas où".
