/**
 * Google Apps Script — Planilha de Leads & Vendas (Voz & Dicção Pro)
 * Cole este código em: Planilha Google Sheets -> Extensões -> Apps Script
 * Depois clique em: Implantar -> Nova implantação -> App da Web
 *   - Executar como: Eu
 *   - Quem pode acessar: Qualquer pessoa
 */

var EXPECTED_SECRET = 'diccaopro_webhook_segredo_2026_infinitepay';
var SHEET_NAME = 'Leads';

function getOrCreateSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.getSheets()[0];
    sheet.setName(SHEET_NAME);
  }
  if (sheet.getLastRow() === 0) {
    var headers = [
      'Data / Hora',
      'Nome',
      'E-mail',
      'WhatsApp',
      'Status',
      'Método',
      'Pedido (NSU)',
      'Recuperar no WhatsApp',
      'UTMs'
    ];
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length)
      .setFontWeight('bold')
      .setBackground('#0f172a')
      .setFontColor('#ffffff');
    sheet.setFrozenRows(1);
    sheet.setColumnWidth(1, 155);
    sheet.setColumnWidth(2, 190);
    sheet.setColumnWidth(3, 220);
    sheet.setColumnWidth(4, 135);
    sheet.setColumnWidth(5, 210);
    sheet.setColumnWidth(6, 110);
    sheet.setColumnWidth(7, 210);
    sheet.setColumnWidth(8, 260);
    sheet.setColumnWidth(9, 180);
  }
  return sheet;
}

function formatBrDate(isoStr) {
  var d = isoStr ? new Date(isoStr) : new Date();
  return Utilities.formatDate(d, 'America/Sao_Paulo', 'dd/MM/yyyy HH:mm:ss');
}

function findMatchingRow(sheet, orderNsu, email, cellphone) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return -1;
  var values = sheet.getRange(2, 1, lastRow - 1, 7).getValues();
  for (var i = values.length - 1; i >= 0; i--) {
    var rowEmail = String(values[i][2] || '').trim().toLowerCase();
    var rowPhone = String(values[i][3] || '').replace(/\D+/g, '');
    var rowNsu = String(values[i][6] || '').trim();
    if (orderNsu && rowNsu && rowNsu === orderNsu) return i + 2;
    if (email && rowEmail && rowEmail === email) return i + 2;
    if (cellphone && rowPhone && rowPhone === cellphone) return i + 2;
  }
  return -1;
}

function doPost(e) {
  try {
    var data = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (EXPECTED_SECRET && data.secret !== EXPECTED_SECRET) {
      return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'unauthorized' }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    var sheet = getOrCreateSheet();
    var action = String(data.action || 'upsert_lead');
    var name = String(data.name || '').trim();
    var email = String(data.email || '').trim().toLowerCase();
    var cellphone = String(data.cellphone || '').replace(/\D+/g, '');
    var status = String(data.status || 'PENDENTE').trim();
    var method = String(data.method || '').trim();
    var orderNsu = String(data.orderNsu || '').trim();
    var whatsappLink = String(data.whatsappLink || '').trim();
    var utms = String(data.utms || '').trim();
    var nowBr = formatBrDate(data.timestamp);

    var rowIndex = findMatchingRow(sheet, orderNsu, email, cellphone);

    if (action === 'mark_paid') {
      if (rowIndex > 0) {
        sheet.getRange(rowIndex, 5).setValue(status).setBackground('#dcfce7').setFontColor('#166534').setFontWeight('bold');
        if (method) sheet.getRange(rowIndex, 6).setValue(method);
        if (orderNsu) sheet.getRange(rowIndex, 7).setValue(orderNsu);
      } else {
        sheet.appendRow([nowBr, name || 'Aluno(a)', email, cellphone, status, method, orderNsu, '', utms]);
        var newRow = sheet.getLastRow();
        sheet.getRange(newRow, 5).setBackground('#dcfce7').setFontColor('#166534').setFontWeight('bold');
      }
      return ContentService.createTextOutput(JSON.stringify({ ok: true, action: 'mark_paid' }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    // upsert_lead (Passo 1 ou Passo 2) — usa RichTextValue (link clicável que nunca dá #ERROR! em PT-BR ou EN)
    var richLink = whatsappLink
      ? SpreadsheetApp.newRichTextValue().setText('💬 Chamar no WhatsApp').setLinkUrl(whatsappLink).build()
      : null;

    if (rowIndex > 0) {
      var currentStatus = String(sheet.getRange(rowIndex, 5).getValue() || '');
      if (currentStatus.indexOf('PAGO') === -1) {
        sheet.getRange(rowIndex, 1).setValue(nowBr);
        if (name) sheet.getRange(rowIndex, 2).setValue(name);
        if (email) sheet.getRange(rowIndex, 3).setValue(email);
        if (cellphone) sheet.getRange(rowIndex, 4).setValue(cellphone);
        sheet.getRange(rowIndex, 5).setValue(status).setBackground('#fef9c3').setFontColor('#854d0e');
        if (method) sheet.getRange(rowIndex, 6).setValue(method);
        if (orderNsu) sheet.getRange(rowIndex, 7).setValue(orderNsu);
        if (richLink) sheet.getRange(rowIndex, 8).setRichTextValue(richLink);
        if (utms) sheet.getRange(rowIndex, 9).setValue(utms);
      }
    } else {
      sheet.appendRow([nowBr, name, email, cellphone, status, method, orderNsu, '', utms]);
      var r = sheet.getLastRow();
      sheet.getRange(r, 5).setBackground('#fef9c3').setFontColor('#854d0e');
      if (richLink) sheet.getRange(r, 8).setRichTextValue(richLink);
    }

    return ContentService.createTextOutput(JSON.stringify({ ok: true, action: 'upsert_lead' }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function doGet() {
  getOrCreateSheet();
  return ContentService.createTextOutput(JSON.stringify({ ok: true, service: 'Voz & Dicção Pro Leads Sheet' }))
    .setMimeType(ContentService.MimeType.JSON);
}
