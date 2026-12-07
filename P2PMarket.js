/* ============================================================
   MERCADO P2P — storage local e transferências com escrow
   ------------------------------------------------------------
   O protótipo usa localStorage. A quantidade anunciada é removida
   do inventário do vendedor e fica retida no anúncio (escrow).
   Em produção, todas estas operações devem ficar no backend.
   ============================================================ */
(function(){
'use strict';

const LS_ACCOUNTS = 'pi_accounts';
const LS_MARKET = 'pi_p2p_market';
const VERSION = 1;

function config(){
  return (window.PokeDB && window.PokeDB.P2P_CONFIG) || {
    version:VERSION, goldTaxRate:0.02, diamondsTaxRate:0,
    maxQuantity:999, maxUnitPrice:1000000000, anonymousLabel:'Anônimo'
  };
}

function loadAccounts(){
  try{ return JSON.parse(localStorage.getItem(LS_ACCOUNTS) || '{}') || {}; }
  catch(e){ return {}; }
}

function persistAccounts(accounts){
  localStorage.setItem(LS_ACCOUNTS, JSON.stringify(accounts));
}

function normalizeState(raw){
  const state = {
    version:VERSION,
    listings:Array.isArray(raw && raw.listings) ? raw.listings : [],
    transactions:Array.isArray(raw && raw.transactions) ? raw.transactions : []
  };
  state.listings = state.listings.filter(listing =>
    listing && typeof listing.id === 'string' && PokeDB.ITEMS[listing.itemKey] &&
    typeof listing.sellerKey === 'string' && listing.sellerKey.length > 0 &&
    Number.isInteger(listing.quantity) && listing.quantity > 0 &&
    Number.isSafeInteger(listing.unitPrice) && listing.unitPrice > 0 &&
    Number.isSafeInteger(listing.total) && listing.total === listing.quantity * listing.unitPrice &&
    (listing.currency === 'gold' || listing.currency === 'diamonds') &&
    ['active','sold','cancelled'].includes(listing.status)
  );
  return state;
}

function loadState(){
  let raw = {};
  try{ raw = JSON.parse(localStorage.getItem(LS_MARKET) || '{}') || {}; }
  catch(e){ raw = {}; }
  return normalizeState(raw);
}

function persistState(state){
  localStorage.setItem(LS_MARKET, JSON.stringify(normalizeState(state)));
}

function activeListings(state){
  state = state || loadState();
  return state.listings.filter(listing => listing.status === 'active');
}

function calculateFee(total, currency){
  const cfg = config();
  const rate = currency === 'gold'
    ? Number(cfg.goldTaxRate) || 0
    : Number(cfg.diamondsTaxRate) || 0;
  if(total <= 0 || rate <= 0) return 0;
  return Math.max(1, Math.ceil((total * rate) - 0.0000001));
}

function makeId(prefix){
  return prefix + '-' + Date.now().toString(36) + '-' +
    Math.floor(Math.random() * 1296).toString(36);
}

function sellerName(listing){
  if(!listing) return '';
  if(listing.anonymous) return config().anonymousLabel || 'Anônimo';
  return listing.sellerName || 'Jogador desconhecido';
}

function currentAccountKey(game){
  return game && game.player && game.player.name
    ? String(game.player.name).toLowerCase()
    : '';
}

function syncCurrentAccount(accounts, game){
  const key = currentAccountKey(game);
  if(!key || !accounts[key]) return;
  accounts[key].save = game.getSaveData();
}

function createListing(options){
  options = options || {};
  const game = options.game;
  const itemKey = options.itemKey;
  const quantity = Number(options.quantity);
  const unitPrice = Number(options.unitPrice);
  const currency = options.currency;
  const anonymous = !!options.anonymous;
  const cfg = config();
  const item = PokeDB.ITEMS[itemKey];
  const sellerKey = String(options.sellerKey || currentAccountKey(game)).toLowerCase();

  if(!game || !game.player || !game.inv) return {ok:false, error:'Jogador inválido.'};
  if(!item) return {ok:false, error:'Item inexistente.'};
  if(!Number.isInteger(quantity) || quantity <= 0 || quantity > cfg.maxQuantity){
    return {ok:false, error:`Quantidade deve estar entre 1 e ${cfg.maxQuantity}.`};
  }
  if(!Number.isSafeInteger(unitPrice) || unitPrice <= 0 || unitPrice > cfg.maxUnitPrice){
    return {ok:false, error:'Preço unitário inválido.'};
  }
  if(currency !== 'gold' && currency !== 'diamonds'){
    return {ok:false, error:'Moeda de anúncio inválida.'};
  }
  const have = Number(game.inv[itemKey]) || 0;
  if(quantity > have) return {ok:false, error:'Você não possui essa quantidade.'};

  const total = quantity * unitPrice;
  if(!Number.isSafeInteger(total)) return {ok:false, error:'Valor total inválido.'};
  const fee = calculateFee(total, currency);
  if(currency === 'gold' && game.player.gold < fee){
    return {ok:false, error:`Ouro insuficiente para a taxa de ${fee}.`};
  }

  const state = loadState();
  const listing = {
    id:makeId('p2p'),
    itemKey,
    quantity,
    unitPrice,
    total,
    currency,
    anonymous,
    sellerKey,
    createdAt:Date.now(),
    status:'active',
    escrow:true
  };
  if(!anonymous) listing.sellerName = options.sellerName || game.player.name;

  const oldStock = game.inv[itemKey];
  const oldGold = game.player.gold;
  game.inv[itemKey] = oldStock - quantity;
  if(currency === 'gold') game.player.gold = oldGold - fee;

  const accounts = loadAccounts();
  if(!accounts[sellerKey]){
    game.inv[itemKey] = oldStock;
    game.player.gold = oldGold;
    return {ok:false, error:'Conta do vendedor não encontrada.'};
  }

  try{
    syncCurrentAccount(accounts, game);
    persistAccounts(accounts);
    state.listings.push(listing);
    persistState(state);
  }catch(e){
    game.inv[itemKey] = oldStock;
    game.player.gold = oldGold;
    try{ syncCurrentAccount(accounts, game); persistAccounts(accounts); }catch(e2){}
    return {ok:false, error:'Não foi possível criar o anúncio no armazenamento local.'};
  }

  return {ok:true, listing, fee, total};
}

function buyListing(options){
  options = options || {};
  const game = options.game;
  const listingId = options.listingId;
  const buyerKey = String(options.buyerKey || currentAccountKey(game)).toLowerCase();
  if(!game || !game.player || !game.inv) return {ok:false, error:'Comprador inválido.'};

  const state = loadState();
  const listing = state.listings.find(entry => entry.id === listingId && entry.status === 'active');
  if(!listing) return {ok:false, error:'Anúncio indisponível.'};
  if(listing.sellerKey === buyerKey) return {ok:false, error:'Você não pode comprar seu próprio anúncio.'};

  const total = listing.total;
  const currency = listing.currency;
  if(game.player[currency] < total){
    return {ok:false, error:currency === 'gold' ? 'Ouro insuficiente.' : 'Diamantes insuficientes.'};
  }

  const accounts = loadAccounts();
  const buyerAccount = accounts[buyerKey];
  const sellerAccount = accounts[listing.sellerKey];
  if(!buyerAccount) return {ok:false, error:'Conta do comprador não encontrada.'};
  if(!sellerAccount || !sellerAccount.save) return {ok:false, error:'Conta do vendedor não encontrada.'};

  const oldBalance = game.player[currency];
  const oldStock = Number(game.inv[listing.itemKey]) || 0;
  const sellerSave = sellerAccount.save;
  const oldSellerBalance = Number(sellerSave[currency]) || 0;

  game.player[currency] = oldBalance - total;
  game.inv[listing.itemKey] = oldStock + listing.quantity;
  sellerSave[currency] = oldSellerBalance + total;
  sellerSave.inv = sellerSave.inv || {};
  sellerSave.inv[listing.itemKey] = (Number(sellerSave.inv[listing.itemKey]) || 0);

  listing.status = 'sold';
  listing.soldAt = Date.now();
  listing.buyerKey = buyerKey;
  state.transactions.unshift({
    id:makeId('tx'), listingId:listing.id, itemKey:listing.itemKey,
    quantity:listing.quantity, total, currency, anonymous:listing.anonymous,
    sellerKey:listing.sellerKey, buyerKey, type:'sale', createdAt:Date.now()
  });
  state.transactions = state.transactions.slice(0,100);

  try{
    syncCurrentAccount(accounts, game);
    persistAccounts(accounts);
    persistState(state);
  }catch(e){
    game.player[currency] = oldBalance;
    game.inv[listing.itemKey] = oldStock;
    sellerSave[currency] = oldSellerBalance;
    try{ syncCurrentAccount(accounts, game); persistAccounts(accounts); }catch(e2){}
    return {ok:false, error:'Não foi possível concluir a compra no armazenamento local.'};
  }

  return {ok:true, listing, total, currency, quantity:listing.quantity, itemKey:listing.itemKey};
}

function cancelListing(options){
  options = options || {};
  const game = options.game;
  const listingId = options.listingId;
  const cancellerKey = String(options.cancellerKey || currentAccountKey(game)).toLowerCase();
  const state = loadState();
  const listing = state.listings.find(entry => entry.id === listingId && entry.status === 'active');
  if(!listing) return {ok:false, error:'Anúncio indisponível.'};
  if(listing.sellerKey !== cancellerKey) return {ok:false, error:'Somente o vendedor pode cancelar.'};

  const accounts = loadAccounts();
  const sellerAccount = accounts[cancellerKey];
  if(!sellerAccount || !sellerAccount.save) return {ok:false, error:'Conta do vendedor não encontrada.'};

  const isCurrentSeller = !!game && currentAccountKey(game) === cancellerKey;
  const oldStock = isCurrentSeller
    ? Number(game.inv[listing.itemKey]) || 0
    : Number(sellerAccount.save.inv && sellerAccount.save.inv[listing.itemKey]) || 0;

  if(isCurrentSeller) game.inv[listing.itemKey] = oldStock + listing.quantity;
  else{
    sellerAccount.save.inv = sellerAccount.save.inv || {};
    sellerAccount.save.inv[listing.itemKey] = oldStock + listing.quantity;
  }

  listing.status = 'cancelled';
  listing.cancelledAt = Date.now();
  state.transactions.unshift({
    id:makeId('tx'), listingId:listing.id, itemKey:listing.itemKey,
    quantity:listing.quantity, total:listing.total, currency:listing.currency,
    anonymous:listing.anonymous, sellerKey:listing.sellerKey,
    type:'cancellation', createdAt:Date.now()
  });
  state.transactions = state.transactions.slice(0,100);

  try{
    if(isCurrentSeller) syncCurrentAccount(accounts, game);
    persistAccounts(accounts);
    persistState(state);
  }catch(e){
    if(isCurrentSeller) game.inv[listing.itemKey] = oldStock;
    else sellerAccount.save.inv[listing.itemKey] = oldStock;
    try{ persistAccounts(accounts); }catch(e2){}
    return {ok:false, error:'Não foi possível cancelar o anúncio no armazenamento local.'};
  }

  return {ok:true, listing, returned:listing.quantity, feeRetained:true};
}

window.P2PMarket = {
  storageKey:LS_MARKET,
  loadState,
  persistState,
  activeListings,
  calculateFee,
  sellerName,
  createListing,
  buyListing,
  cancelListing
};
})();
