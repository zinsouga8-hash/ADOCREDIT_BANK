# ADOCREDIT BANK — Plateforme Bancaire Numérique de Simulation

Plateforme Full-Stack de simulation bancaire (siège fictif en France) conçue pour les démonstrations et expérimentations techniques. **Toutes les opérations, cartes bancaires, IBAN et financements sont purement simulés et sans valeur financière réelle.**

---

## 1. Architecture Technique (Déploiement Unique Render)

- **Frontend** : React 19 + TypeScript + Tailwind CSS v4 (servi directement par Express en production depuis `dist/`).
- **Backend** : Node.js + Express (`server.ts`) exposant les routes REST sous `/api/*` et le contrôle `/health`.
- **Base de données** : Supabase PostgreSQL (`pg` + `migrations/001_init.sql`) — base relationnelle uniquement (sans Supabase Auth/Hosting). En développement local sans `DATABASE_URL`, un magasin atomique persistant sur disque (`.data/adocredit_store.json`) permet de tester immédiatement toutes les fonctionnalités.
- **Vérification e-mail OTP préalable** : Toute création de compte client exige d'abord l'envoi et la validation d'un code OTP à 6 chiffres par e-mail avant l'accès au formulaire d'inscription.
- **E-mails automatiques** : SMTP via Nodemailer (codes OTP à usage unique, confirmations, réinitialisation mot de passe, alertes).
- **Assistance clientèle** : Messagerie Zoho Mail (`ZOHO_SUPPORT_EMAIL`) avec `Reply-To` automatique sur l’adresse du client.

---

## 2. Configuration de Supabase PostgreSQL

1. Créez un projet sur [Supabase](https://supabase.com/).
2. Dans **Project Settings → Database → Connection string**, copiez l’URI PostgreSQL (**Session pooler** ou **Transaction pooler**, port `6543` ou `5432`).
3. Définissez la variable d’environnement `DATABASE_URL` :
   ```env
   DATABASE_URL=postgresql://postgres.[PROJECT-REF]:[MOT-DE-PASSE]@aws-0-eu-west-3.pooler.supabase.com:6543/postgres
   ```
4. La migration `migrations/001_init.sql` s’applique automatiquement à la première requête ou manuellement via :
   ```bash
   npm run migrate
   ```

---

## 3. Configuration des e-mails sur Render (Resend recommandé ou SMTP)

### Option recommandée sans identifiant SMTP : Resend
1. Créez une clé API sur [Resend](https://resend.com/) et vérifiez votre domaine `adocreditbank.online` (ou utilisez `onboarding@resend.dev` pendant vos premiers essais).
2. Ajoutez dans **Render → Environment** :
```env
RESEND_API_KEY=re_votre_cle_api
RESEND_FROM="ADOCREDIT BANK <noreply@adocreditbank.online>"
```

### Option alternative : SMTP standard
Renseignez les variables SMTP dans Render :
```env
SMTP_HOST=smtp.zoho.eu
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=noreply@adocreditbank.online
SMTP_PASS=VOTRE_MOT_DE_PASSE_APPLICATION
SMTP_FROM="ADOCREDIT BANK <noreply@adocreditbank.online>"
```

### Assistance clientèle Zoho Mail
1. Créez votre boîte professionnelle sur Zoho Mail et configurez les enregistrements DNS (`MX`, `SPF`, `DKIM`) sur votre domaine.
2. Définissez `ZOHO_SUPPORT_EMAIL=support@votre-domaine.com`.
3. Lorsqu’un client envoie une demande depuis l’onglet **Assistance**, le serveur transmet l’e-mail à Zoho Mail avec `replyTo` positionné sur l’adresse du client : les réponses envoyées depuis Zoho Mail parviennent directement au client.

---

## 4. Déploiement Unique sur Render

Le projet inclut `render.yaml` pour un déploiement en **un seul Web Service Render** :

1. Poussez ce dépôt sur GitHub.
2. Sur Render, créez un nouveau **Web Service** (ou utilisez le Blueprint `render.yaml`).
3. Paramètres Render :
   - **Build Command** : `npm ci && npm run build`
   - **Start Command** : `npm run start`
   - **Health Check Path** : `/health`
4. Ajoutez les variables d’environnement dans **Render → Environment** (`DATABASE_URL`, `SESSION_SECRET`, `APP_URL`, `SMTP_*`, `ZOHO_SUPPORT_EMAIL`, `ADMIN_INITIAL_EMAIL`, `ADMIN_INITIAL_PASSWORD`, `ADMIN_INITIAL_USERNAME`).
5. Associez votre domaine personnalisé et activez HTTPS automatique dans Render.

---

## 5. Compte Super Administrateur Unique (URL cachée `/admin`)

Aucun lien ou bouton d’administration n’est affiché sur les pages publiques. L’accès d’administration se fait exclusivement en naviguant vers **`/admin`**.

- **Authentification renforcée (Mot de passe + Code PIN à 6 chiffres)** :
  Les comptes clients et le compte Super Administrateur exigent un mot de passe et un code PIN personnel à 6 chiffres à la connexion.
- **Initialisation par variables d’environnement (optionnel en surcharge)** :
  Définissez dans vos secrets/Render :
  ```env
  ADMIN_INITIAL_EMAIL=admin@votre-domaine.com
  ADMIN_INITIAL_USERNAME=ADM-PRINCIPAL
  ADMIN_INITIAL_PASSWORD=UnMotDePasseTresRobuste12+
  ADMIN_INITIAL_PIN=776655
  ```
  Au démarrage du serveur, le compte Super Administrateur unique est provisionné automatiquement s’il n’existe pas encore.
- **Modification des accès** : Une fois connecté sur `/admin`, le Super Administrateur peut modifier son identifiant, son adresse e-mail, ses coordonnées, son mot de passe et son code PIN à 6 chiffres depuis l’onglet **Profil & Sécurité**.

---

## 6. Sauvegardes et Restauration

- **Sauvegarde applicative** : Depuis l’espace Super Administrateur → **Audit & Sauvegardes**, cliquez sur **Exporter sauvegarde complète** (`/api/admin/backup`) pour télécharger un instantané JSON horodaté (sans mots de passe).
- **Sauvegarde PostgreSQL (Supabase)** : Activez les sauvegardes automatiques quotidiennes dans Supabase ou exportez via `pg_dump` :
  ```bash
  pg_dump "$DATABASE_URL" --no-owner --no-acl -F c -f adocredit_backup.dump
  ```
- **Restauration** :
  ```bash
  pg_restore --dbname="$DATABASE_URL" --clean --if-exists adocredit_backup.dump
  ```
