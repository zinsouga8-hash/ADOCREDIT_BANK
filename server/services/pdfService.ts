import PDFDocument from 'pdfkit';
import {
  ACCOUNT_TYPE_LABELS,
  FINANCING_STATUS_LABELS,
  SIMULATION_LEGAL_NOTICE,
  TX_STATUS_LABELS,
  TX_TYPE_LABELS,
  formatMoney,
} from '../../src/shared/banking.ts';

function renderHeader(doc: PDFKit.PDFDocument, docTitle: string, reference: string) {
  doc.rect(0, 0, doc.page.width, 92).fill('#0B1F3A');
  doc
    .fillColor('#FFFFFF')
    .font('Helvetica-Bold')
    .fontSize(18)
    .text('ADOCREDIT BANK', 44, 24);
  doc
    .fillColor('#CBD5E1')
    .font('Helvetica')
    .fontSize(9.5)
    .text('Siège fictif : 24 Avenue de l’Opéra, Paris, France · Plateforme de simulation', 44, 48);
  doc
    .fillColor('#FFFFFF')
    .font('Helvetica-Bold')
    .fontSize(11)
    .text(docTitle, 44, 66);
  doc
    .font('Helvetica')
    .fontSize(9)
    .text(`Réf : ${reference}`, 360, 30, { align: 'right', width: doc.page.width - 404 });

  // Mandatory simulation banner
  doc.rect(44, 106, doc.page.width - 88, 28).fillAndStroke('#F4F6F9', '#0B1F3A');
  doc
    .fillColor('#0B1F3A')
    .font('Helvetica-Bold')
    .fontSize(8.5)
    .text(SIMULATION_LEGAL_NOTICE, 44, 116, {
      align: 'center',
      width: doc.page.width - 88,
    });

  doc.y = 152;
}

function renderFooter(doc: PDFKit.PDFDocument) {
  const bottom = doc.page.height - 48;
  doc
    .moveTo(44, bottom - 8)
    .lineTo(doc.page.width - 44, bottom - 8)
    .strokeColor('#E2E8F0')
    .stroke();
  doc
    .fillColor('#64748B')
    .font('Helvetica')
    .fontSize(8)
    .text(
      `${SIMULATION_LEGAL_NOTICE} · Émis le ${new Date().toLocaleString('fr-FR')}`,
      44,
      bottom,
      { align: 'center', width: doc.page.width - 88 }
    );
}

export function generateStatementPdf(params: {
  reference: string;
  clientName: string;
  clientCode: string;
  clientAddress: string;
  clientCountry: string;
  account: {
    accountNumber: string;
    ibanSim: string;
    accountType: string;
    currency: string;
    availableBalanceCents: number;
    ledgerBalanceCents: number;
  };
  transactions: Array<{
    createdAt: string;
    reference: string;
    operationType: string;
    description: string;
    amountCents: number;
    currency: string;
    status: string;
    isCredit: boolean;
  }>;
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 44 });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    renderHeader(doc, 'RELEVÉ DE COMPTE BANCAIRE SIMULÉ', params.reference);

    doc.fillColor('#0B1F3A').font('Helvetica-Bold').fontSize(10.5).text('Titulaire du compte simulé', 44, doc.y);
    doc.font('Helvetica').fontSize(9.5).fillColor('#1E293B');
    doc.text(`${params.clientName} (${params.clientCode})`);
    doc.text(`${params.clientAddress}, ${params.clientCountry}`);
    doc.moveDown(0.8);

    const boxTop = doc.y;
    doc.rect(44, boxTop, doc.page.width - 88, 66).fillAndStroke('#F4F6F9', '#CBD5E1');
    doc.fillColor('#0B1F3A').font('Helvetica-Bold').fontSize(9.5);
    doc.text(
      `Compte : ${ACCOUNT_TYPE_LABELS[params.account.accountType as keyof typeof ACCOUNT_TYPE_LABELS] || params.account.accountType} (${params.account.currency})`,
      56,
      boxTop + 10
    );
    doc.font('Helvetica').fontSize(9).fillColor('#334155');
    doc.text(`N° de compte : ${params.account.accountNumber}`, 56, boxTop + 26);
    doc.text(`IBAN fictif : ${params.account.ibanSim}`, 56, boxTop + 40);

    doc.font('Helvetica-Bold').fillColor('#0B1F3A');
    doc.text(
      `Solde disponible : ${formatMoney(params.account.availableBalanceCents, params.account.currency)}`,
      320,
      boxTop + 18,
      { width: 220, align: 'right' }
    );
    doc.font('Helvetica').fillColor('#475569');
    doc.text(
      `Solde comptable : ${formatMoney(params.account.ledgerBalanceCents, params.account.currency)}`,
      320,
      boxTop + 36,
      { width: 220, align: 'right' }
    );

    doc.y = boxTop + 82;
    doc.fillColor('#0B1F3A').font('Helvetica-Bold').fontSize(10.5).text('Opérations enregistrées');
    doc.moveDown(0.4);

    if (params.transactions.length === 0) {
      doc.font('Helvetica').fontSize(9.5).fillColor('#64748B').text('Aucune opération enregistrée sur ce compte.');
    } else {
      for (const tx of params.transactions.slice(0, 35)) {
        if (doc.y > doc.page.height - 90) {
          renderFooter(doc);
          doc.addPage();
          renderHeader(doc, 'RELEVÉ DE COMPTE BANCAIRE SIMULÉ (SUITE)', params.reference);
        }
        const y = doc.y;
        const dateStr = new Date(tx.createdAt).toLocaleDateString('fr-FR');
        const typeLabel = TX_TYPE_LABELS[tx.operationType as keyof typeof TX_TYPE_LABELS] || tx.operationType;
        const statusLabel = TX_STATUS_LABELS[tx.status as keyof typeof TX_STATUS_LABELS] || tx.status;
        const sign = tx.isCredit ? '+' : '-';
        doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#0B1F3A').text(`${dateStr} · ${tx.reference}`, 44, y);
        doc.font('Helvetica').fontSize(8.5).fillColor('#334155').text(`${typeLabel} — ${tx.description} (${statusLabel})`, 44, y + 11, {
          width: 360,
        });
        doc.font('Helvetica-Bold').fontSize(9).fillColor('#0B1F3A').text(`${sign} ${formatMoney(tx.amountCents, tx.currency)}`, 410, y + 4, {
          width: 140,
          align: 'right',
        });
        doc.y = y + 28;
        doc.moveTo(44, doc.y).lineTo(doc.page.width - 44, doc.y).strokeColor('#E2E8F0').stroke();
        doc.y += 6;
      }
    }

    renderFooter(doc);
    doc.end();
  });
}

export function generateTransactionReceiptPdf(params: {
  reference: string;
  clientName: string;
  clientCode: string;
  operationType: string;
  status: string;
  amountCents: number;
  currency: string;
  convertedAmountCents: number;
  targetCurrency: string;
  description: string;
  fromAccountNumber?: string;
  toAccountLabel?: string;
  createdAt: string;
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 44 });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    renderHeader(doc, 'JUSTIFICATIF D’OPÉRATION BANCAIRE SIMULÉE', params.reference);

    const rows: Array<[string, string]> = [
      ['Référence d’opération', params.reference],
      ['Client titulaire', `${params.clientName} (${params.clientCode})`],
      ['Type d’opération', TX_TYPE_LABELS[params.operationType as keyof typeof TX_TYPE_LABELS] || params.operationType],
      ['Statut', TX_STATUS_LABELS[params.status as keyof typeof TX_STATUS_LABELS] || params.status],
      ['Montant simulé', formatMoney(params.amountCents, params.currency)],
      ['Montant crédité / cible', formatMoney(params.convertedAmountCents, params.targetCurrency)],
      ['Compte émetteur', params.fromAccountNumber || 'Externe / Simulation'],
      ['Compte / Bénéficiaire cible', params.toAccountLabel || 'Externe / Simulation'],
      ['Motif / Description', params.description],
      ['Date et heure', new Date(params.createdAt).toLocaleString('fr-FR')],
    ];

    for (const [label, value] of rows) {
      const y = doc.y;
      doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#64748B').text(label, 44, y, { width: 190 });
      doc.font('Helvetica').fontSize(10).fillColor('#0B1F3A').text(value, 240, y, { width: 310 });
      doc.moveDown(0.9);
      doc.moveTo(44, doc.y).lineTo(doc.page.width - 44, doc.y).strokeColor('#F1F5F9').stroke();
      doc.moveDown(0.5);
    }

    renderFooter(doc);
    doc.end();
  });
}

export function generateFinancingPdf(params: {
  reference: string;
  clientName: string;
  clientCode: string;
  amountCents: number;
  currency: string;
  durationMonths: number;
  purpose: string;
  employmentInfo: string;
  monthlyIncomeCents: number;
  status: string;
  adminComment: string;
  createdAt: string;
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 44 });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    renderHeader(doc, 'DOSSIER DE DEMANDE DE FINANCEMENT SIMULÉ', params.reference);

    const rows: Array<[string, string]> = [
      ['Référence du dossier', params.reference],
      ['Demandeur', `${params.clientName} (${params.clientCode})`],
      ['Montant souhaité', formatMoney(params.amountCents, params.currency)],
      ['Durée souhaitée', `${params.durationMonths} mois`],
      ['Revenu mensuel déclaré (fictif)', formatMoney(params.monthlyIncomeCents, params.currency)],
      ['Situation professionnelle', params.employmentInfo],
      ['Motif du financement', params.purpose],
      ['Statut du dossier', FINANCING_STATUS_LABELS[params.status as keyof typeof FINANCING_STATUS_LABELS] || params.status],
      ['Commentaire administratif', params.adminComment || 'Aucun commentaire enregistré'],
      ['Date de création', new Date(params.createdAt).toLocaleString('fr-FR')],
    ];

    for (const [label, value] of rows) {
      const y = doc.y;
      doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#64748B').text(label, 44, y, { width: 195 });
      doc.font('Helvetica').fontSize(10).fillColor('#0B1F3A').text(value, 245, y, { width: 305 });
      doc.moveDown(0.9);
      doc.moveTo(44, doc.y).lineTo(doc.page.width - 44, doc.y).strokeColor('#F1F5F9').stroke();
      doc.moveDown(0.5);
    }

    renderFooter(doc);
    doc.end();
  });
}
