import moveDec from 'move-decimal-point'
import { sat2btc } from 'fmtbtc'
import { maxBlockWeight, nativeAssetLabel, satoshisPerBitcoin } from '../const'
import { isNativeOut } from '../util'
import { ConfidentialBadge } from '../components/status-badge'
import { AmountWithUsd } from '../components/amount-with-usd'
import { isBitcoinOrLiquidMainnet } from '../lib/network'

const DEFAULT_ISSUED_PRECISION = 0
    , NATIVE_PRECISION = 8

const pad = n => n < 10 ? '0'+n : n

const formatTimezone = time => {
  const tzOffset = time.getTimezoneOffset() * -1;
  return tzOffset == 0 ? 'UTC' : 'GMT ' + (tzOffset < 0 ? '' : '+') + (tzOffset/60)
}

export const formatTime = (unix, with_tz = true) => {
  const time = new Date(unix*1000)

  return `${time.getFullYear()}-${pad(time.getMonth() + 1)}-${pad(time.getDate())}`
       + ` ${pad(time.getHours())}:${pad(time.getMinutes())}:${pad(time.getSeconds())}`
       + (with_tz ? ' ' + formatTimezone(time) : '')
}

export const formatSat = (sats, label=nativeAssetLabel) => `${formatNumber(sat2btc(sats), NATIVE_PRECISION)} ${label}`

const formatTrimmedDecimal = value =>
  value.toFixed(2).replace(/\.?0+$/, '')

export const formatFeeRate = (feerate, fallback='N/A') =>
  Number.isFinite(feerate) ? `${formatTrimmedDecimal(feerate)} sat/vB` : fallback

export const formatUsd = (value, fallback='N/A') =>
  Number.isFinite(value)
    ? `$${value.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })} USD`
    : fallback

export const satsToUsd = (satoshis, bitcoinPrice) =>
  Number.isFinite(satoshis) && satoshis >= 0 && Number.isFinite(bitcoinPrice) && bitcoinPrice >= 0
    ? (satoshis / satoshisPerBitcoin) * bitcoinPrice
    : null

// Without a price, leave the USD line blank instead of an N/A line per amount.
export const formatSatWithUsd = (sats, { bitcoinPrice, t } = {}, primary = formatSat(sats)) => {
  if (!isBitcoinOrLiquidMainnet) return primary

  const satoshis = typeof sats == 'bigint' ? Number(sats) : sats
  if (satoshis < 0) {
    console.error('formatSatWithUsd received a negative amount', sats)
    return <AmountWithUsd primary={primary} secondary={t ? t`N/A` : 'N/A'} />
  }

  const usd = satsToUsd(satoshis, bitcoinPrice)

  return <AmountWithUsd primary={primary} secondary={usd == null ? null : formatUsd(usd)} />
}

export const formatAssetAmount = (value, precision=0, t) =>
  <span>
    {formatNumber(precision > 0 ? moveDec(value, -precision) : value, precision)}
  </span>

export const formatOutAmount = (vout, { t, assetMap, bitcoinPrice }, shortDisplay=false) => {
  if (vout.value == null) return <ConfidentialBadge t={t} />

  if (isNativeOut(vout)) {
    const primary = <span>
      {formatNumber(sat2btc(vout.value), NATIVE_PRECISION)}
      { ' ' }
      {!vout.asset ? nativeAssetLabel : <a href={`asset/${vout.asset}`}>{nativeAssetLabel}</a>}
    </span>
    return formatSatWithUsd(vout.value, { t, bitcoinPrice }, primary)
  }

  const [ domain, ticker, name, _precision ] = vout.asset && assetMap && assetMap[vout.asset] || []
      , precision = _precision != null ? _precision : DEFAULT_ISSUED_PRECISION
      , short_id = vout.asset && vout.asset.substr(0, 10)
      , asset_url = vout.asset && `asset/${vout.asset}`

  const amount_el = formatAssetAmount(vout.value, precision, t)
      , asset_link = vout.asset && <a href={asset_url}>{short_id}</a>

  return domain ? shortDisplay
       ? <span>{amount_el} {ticker && <span title={name}>{ticker}</span>} {domain}</span>
       : <span class={{ 'asset-amount-details': true }}>
           <span>{amount_el} {ticker && <span title={name}>{ticker}</span>}</span>
           <span>{domain}</span>
           <em title={vout.asset}>{asset_link}</em>
         </span>
       : vout.asset ? <span>{amount_el} <em title={vout.asset}>{asset_link}</em></span>
       : <span>{amount_el} {t`Unknown`}</span> // should never happen
}

export const formatHex = num => {
  const str = num.toString(16)
  return '0x' + (str.length%2 ? '0' : '') + str
}

// Formats a number for display. Treats the number as a string to avoid rounding errors.
export const formatNumber = (s, precision=null) => {
  let [ whole, dec ] = s.toString().split('.')

  whole = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')

  if (precision != null && precision > 0) {
    if (dec == null) dec = '0'.repeat(precision)
    else if (dec.length < precision) dec += '0'.repeat(precision - dec.length)
  }

  return whole + (dec != null ? '.'+dec : '')
}

export const formatRelativeTime = (fromDate, toDate = new Date(), t) => {
  if (typeof toDate === 'function') {
    t = toDate
    toDate = new Date()
  }

  t = t || ((parts, ...values) => parts.reduce(
    (result, part, index) =>
      result + part + (index < values.length ? values[index] : ''),
    '',
  ))

  if (typeof fromDate === 'number') {
    fromDate = fromDate < 1e12
      ? new Date(fromDate * 1000)
      : new Date(fromDate)
  }

  const diffSeconds = Math.floor((toDate - fromDate) / 1000)

  if (diffSeconds < 5) return t`just now`
  if (diffSeconds < 60) return t`${diffSeconds} seconds ago`

  const diffMinutes = Math.floor(diffSeconds / 60)
  if (diffMinutes < 60) {
    return diffMinutes === 1
      ? t`1 minute ago`
      : t`${diffMinutes} minutes ago`
  }

  const diffHours = Math.floor(diffMinutes / 60)
  if (diffHours < 24) {
    return diffHours === 1
      ? t`1 hour ago`
      : t`${diffHours} hours ago`
  }

  const diffDays = Math.floor(diffHours / 24)
  return diffDays === 1
    ? t`1 day ago`
    : t`${diffDays} days ago`
}

export const getBlockPercentageUsed = blockWeight =>
  Math.round((blockWeight / maxBlockWeight) * 10000) / 100

export const formatJson = obj =>
  JSON.stringify(obj, null, 1)
    //.replace(/^ /mg, '')
    //.replace(/^\{|\}$/g, '')

const parentChainExplorerTxOut = process.env.PARENT_CHAIN_EXPLORER_TXOUT || '/tx/{txid}?output:{vout}'
const parentChainExplorerAddr  = process.env.PARENT_CHAIN_EXPLORER_ADDR || '/address/{addr}'

export const linkToParentOut = ({ txid, vout }, label=`${txid}:${vout}`) =>
  <a href={parentChainExplorerTxOut.replace('{txid}', txid).replace('{vout}', vout)} target="_blank" rel="external">{label}</a>

export const linkToParentAddr = (addr, label=addr) =>
  <a href={parentChainExplorerAddr.replace('{addr}', addr)} target="_blank" rel="external">{label}</a>

export const linkToAddr = (addr, currentAddr) => currentAddr == addr
  ? <button className="current-address-link" type="button" data-scrollTop aria-label={`Scroll to top of address ${addr}`}>{addr}</button>
  : <a href={`address/${addr}`}>{addr}</a>

export const formatVMB = (bytes, suffix) =>
  bytes >= 10000 || bytes == 0 ? `${(bytes / 1000000).toFixed(2)} ${suffix ?? "vMB"}`
: `< 0.01 ${suffix ?? "vMB"}`


export const strTruncate  = (str) => str.substr(0, 10) + '...' + str.substr(str.length-4, str.length);

export const truncateTxid  = (txid) => txid.substr(0, 5) + '...' + txid.substr(txid.length - 5, txid.length);

// Convert hex string to base64
export const hexToBase64 = (hex) => {
    return Buffer.from(hex, 'hex').toString('base64')
}
