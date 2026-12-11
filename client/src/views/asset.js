import { last } from '../util'
import { formatNumber, formatAssetAmount, formatSatWithUsd } from './util'
import layout from './layout'
import { txBox } from './tx'
import { maxMempoolTxs, assetTxsPerPage as perPage, nativeAssetName } from '../const'
import loader from '../components/loading'
import AssetIcon from '../components/asset-icon'
import { ConfidentialBadge, StatusBadge, StatusDot } from '../components/status-badge'
import { InfoStat } from '../components/info-stat'
import {
  AssetContractIcon,
  BurnIcon,
  CopyIcon,
  LinkIcon,
  ShieldIcon,
  TxArrowsIcon,
  UserIcon
} from '../components/icons'

const staticRoot = process.env.STATIC_ROOT || ''
const issuerMetadataDocsUrl = 'https://docs.liquid.net/docs/asset-registry-v2-issuer-api#set-a-custom-field'
const assetTypeLabels = {
  BOND: 'Bond',
  EQUITY: 'Equity',
  ETF: 'ETF',
  ETP: 'ETP',
  PORTFOLIO: 'Portfolio',
  CLOSED_END_FUND: 'Closed-End Fund',
  MUTUAL_FUND: 'Mutual Fund',
  AMP_asset: 'AMP Asset'
}

export default ({ t, asset, assetTxs, goAsset, openTx, spends, tipHeight, loading, ...S }) => {
  if (!asset) return

  const { chain_stats = {}, mempool_stats = {} } = asset
      , total_txs = value(chain_stats.tx_count) + value(mempool_stats.tx_count)
      , shown_txs = assetTxs ? assetTxs.length : 0

      // Paging is on a best-effort basis, and may shift if transactions change
      // while the user is paging.
      , avail_mempool_txs = Math.min(maxMempoolTxs, value(mempool_stats.tx_count))
      , est_curr_chain_seen_count = goAsset.last_txids.length
          ? goAsset.est_chain_seen_count + shown_txs
          : shown_txs - avail_mempool_txs
      , last_seen_txid = shown_txs > 0 && est_curr_chain_seen_count < value(chain_stats.tx_count)
          ? last(assetTxs).txid
          : null
      , next_paging_txids = last_seen_txid
          ? [ ...goAsset.last_txids, last_seen_txid ].join(',')
          : null
      , prev_paging_txids = goAsset.last_txids.length
          ? goAsset.last_txids.slice(0, -1).join(',')
          : null
      , prev_paging_est_count = goAsset.est_chain_seen_count
          ? Math.max(goAsset.est_chain_seen_count-perPage, 0)
          : 0

      , is_native_asset = !asset.issuance_txin
      , has_contract = !!asset.contract
      , is_unregistered = !is_native_asset && !has_contract
      , contract = asset.contract || {}
      , contract_issuer_pubkey = contract.version === 2 ? contract.initial_issuer_pubkey : contract.issuer_pubkey
      , contract_entity = contract.entity || {}
      , registry = asset.registry || {}
      , has_registry = !!asset.registry
      , migrated = registry.initial_issuer_pubkey_source === 'migrated_legacy_record'
      , registry_version = !has_registry ? 'N/A'
          : migrated || (typeof contract.version === 'number' && contract.version >= 1) ? '2'
          : contract.version === 0 && registry.initial_issuer_pubkey_source === 'registry_registration' ? '1'
          : 'N/A'
      , precision = asset.precision != null ? asset.precision : 0
      , has_blinded_issuances =
          chain_stats.has_blinded_issuances || mempool_stats.has_blinded_issuances
      , total_issued = value(chain_stats.issued_amount) + value(mempool_stats.issued_amount)
      , total_burned = value(chain_stats.burned_amount) + value(mempool_stats.burned_amount)
      , total_issuances = value(chain_stats.issuance_count) + value(mempool_stats.issuance_count)
      , is_non_reissuable =
          chain_stats.reissuance_tokens != null &&
          chain_stats.reissuance_tokens === chain_stats.burned_reissuance_tokens
      , circulating = is_native_asset
          ? value(chain_stats.peg_in_amount) + value(mempool_stats.peg_in_amount)
            - value(chain_stats.peg_out_amount) - value(mempool_stats.peg_out_amount)
            - total_burned
          : has_blinded_issuances
            ? null
            : total_issued - total_burned
      , asset_title = is_native_asset
          ? nativeAssetName
          : has_contract
            ? asset.name || contract.name || asset.asset_id
            : shortenValue(asset.asset_id)
      , stats = is_native_asset
          ? [
              { title: 'TOTAL SUPPLY', value: formatSatWithUsd(circulating, { t, ...S }) },
              {
                title: 'PEGGED IN',
                value: formatSatWithUsd(value(chain_stats.peg_in_amount) + value(mempool_stats.peg_in_amount), { t, ...S })
              },
              {
                title: 'PEGGED OUT',
                value: formatSatWithUsd(value(chain_stats.peg_out_amount) + value(mempool_stats.peg_out_amount), { t, ...S })
              },
              { title: 'BURNED', value: formatSatWithUsd(total_burned, { t, ...S }) },
              { title: 'TRANSACTIONS', value: formatNumber(total_txs) }
            ]
          : [
              {
                title: 'TOTAL SUPPLY',
                value: circulating == null
                  ? <ConfidentialBadge t={t} />
                  : formatAssetAmount(circulating, precision, t)
              },
              {
                title: 'ISSUED',
                value: has_blinded_issuances
                  ? <ConfidentialBadge t={t} />
                  : formatAssetAmount(total_issued, precision, t)
              },
              {
                title: 'BURNED',
                value: formatAssetAmount(total_burned, precision, t)
              },
              { title: 'ISSUANCES', value: formatNumber(total_issuances) },
              { title: 'REISSUABLE', value: is_non_reissuable ? t`No` : t`Yes` }
            ]

  return layout(
    [
      <div className="asset-page">
        <div className="table asset-table">
          <AssetIcon href={registry.icon && registry.icon.href} />
          <div className="asset-table-body">
            <div className="asset-title-row">
              <h1 className="asset-title">{asset_title}</h1>
              {!is_native_asset
                ? copyButton(asset.asset_id, t`Copy asset ID`, 'asset-title-copy-button')
                : null}
              {is_unregistered ? (
                <StatusBadge variant="warning">
                  <StatusDot />
                  <span>{t`Unregistered`}</span>
                </StatusBadge>
              ) : null}
            </div>

            <div className="asset-table-details">
              <div className="asset-table-stats">
                {!is_native_asset && has_contract
                  ? <InfoStat title={t`REGISTRY VERSION`} value={registry_version} />
                  : null}
                {stats.map(stat => <InfoStat title={stat.title} value={stat.value} />)}
              </div>
              {asset.issuance_txin ? (
                <a
                  className="asset-table-issuance-link"
                  href={`tx/${asset.issuance_txin.txid}?input:${asset.issuance_txin.vin}&expand`}
                >
                  <p>{t`View Issuance Tx`}</p>
                  <LinkIcon />
                </a>
              ) : null}
            </div>
          </div>
        </div>

        {!is_native_asset && has_contract ? (
          <div className="asset-contract-panels">
            <div className="table asset-contract-table">
              <div className="table-header">
                <div className="table-header-icon-container">
                  <AssetContractIcon />
                </div>
                <h2 className="table-header-title">{t`Contract`}</h2>
                {migrated ? <StatusBadge className="asset-migrated-badge">{t`Migrated`}</StatusBadge> : null}
              </div>

              <div className="detail-grid">
                <div className="detail-grid-row">
                  {detailField('DOMAIN', contract_entity.domain, null, t)}
                  {detailField(
                    contract.version === 2 ? 'INITIAL ISSUER PUBKEY' : 'ISSUER PUBKEY',
                    contract_issuer_pubkey,
                    null,
                    t,
                    shortenValue(contract_issuer_pubkey)
                  )}
                </div>
                <div className="detail-grid-row">
                  {detailField('NAME', contract.name, null, t)}
                  {detailField('PRECISION', contract.precision, null, t)}
                </div>
                <div className="detail-grid-row">
                  {detailField('TICKER', contract.ticker, null, t)}
                  {detailField('VERSION', contract.version, null, t)}
                </div>
              </div>
            </div>
            {issuerMetadataPanel(registry.mutable, t)}
          </div>
        ) : null}

        {!is_native_asset && has_contract
          ? blockstreamAnnotationsPanel(asset.registry, t)
          : null}

        <div className="transactions">
          {assetTxs
            ? assetTxs.reduce((boxes, tx) => [
                ...boxes,
                ...assetTransactionHeaders(tx, asset, t).map(({ title, tooltip, Icon }) =>
                  txBox(tx, {
                    openTx,
                    tipHeight,
                    t,
                    spends,
                    headerTitle: title,
                    headerTooltip: tooltip,
                    HeaderIcon: Icon,
                    ...S
                  })
                )
              ], [])
            : loader()}
        </div>

        <div className="load-more-container">
          <div>
            {loading ? (
              <div className="load-more g-btn primary-btn font-btn-2 disabled">
                <span>{t`Loading...`}</span>
                <div>{loader('small')}</div>
              </div>
            ) : (
              pagingNav(
                asset,
                last_seen_txid,
                est_curr_chain_seen_count,
                prev_paging_txids,
                next_paging_txids,
                prev_paging_est_count,
                t
              )
            )}
          </div>
        </div>
      </div>
    ],
    { t, activeTab: 'assets', ...S }
  )
}

const value = n => n || 0

const shortenValue = value =>
  value && value.length > 20
    ? `${value.substr(0, 10)}...${value.substr(-10)}`
    : value

const display = value =>
  value == null || value === '' ? 'N/A' : value

const copyButton = (value, label, className) =>
  <div
    className={[ className, 'table-copy-button', 'code-button-btn' ].filter(Boolean).join(' ')}
    role="button"
    tabindex="0"
    data-clipboardCopy={String(value)}
    aria-label={label}
  >
    <CopyIcon />
  </div>

const detailField = (label, value, className, t, displayed_value = value) => {
  const displayed = display(displayed_value)

  return (
    <div className="detail-field">
      <p className="detail-field-label">{label}</p>
      <div className="detail-field-content">
        <p className={className}>{displayed}</p>
        {displayed !== 'N/A'
          ? copyButton(value, t`Copy ${label.toLowerCase()}`)
          : null}
      </div>
    </div>
  )
}

const formatCustomMetadataValue = value =>
  typeof value === 'string'
    ? (value === '' ? '""' : value)
    : value === undefined
      ? 'N/A'
      : JSON.stringify(value)

const issuerMetadataPanel = (mutable, t) => {
  const custom = mutable && mutable.custom
      , fields = custom && typeof custom === 'object' && !Array.isArray(custom)
          ? Object.entries(custom)
          : null

  return (
    <div className="table asset-issuer-metadata">
      <div className="table-header">
        <div className="table-header-icon-container"><UserIcon /></div>
        <h2 className="table-header-title">{t`Issuer Provided Metadata`}</h2>
      </div>
      {fields && fields.length ? (
        <dl className="detail-grid">
          {fields.map(([key, value]) =>
            <div className="detail-field" key={key}>
              <dt className="detail-field-label">{key}</dt>
              <dd className="detail-field-content">
                {formatCustomMetadataValue(value)}
              </dd>
            </div>
          )}
        </dl>
      ) : (
        <div className="asset-metadata-empty">
          {fields ? [
            <p className="asset-metadata-empty-title">
              {t`The issuer hasn't added any information yet.`}
            </p>,
            <p className="asset-metadata-empty-description">
              {t`Issuers can add details such as a website, ISIN or maturity in the asset registry.`}{' '}
              <a
                className="asset-metadata-empty-link"
                href={issuerMetadataDocsUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t`How to add`} {'\u2192'}
              </a>
            </p>
          ] : (
            <p className="asset-metadata-empty-title">
              {t`Custom metadata is unavailable.`}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

const getBlockstreamAnnotations = (admin, t) => {
  const fields = []
  if (typeof admin.asset_type === 'string' && admin.asset_type !== '') {
    fields.push({
      key: 'asset_type',
      label: t`ASSET TYPE`,
      value: assetTypeLabels[admin.asset_type] || admin.asset_type
    })
  }
  if (typeof admin.asset_class === 'string' && admin.asset_class !== '') {
    fields.push({
      key: 'asset_class',
      label: t`ASSET CLASS`,
      value: admin.asset_class
    })
  }
  if (admin.featured === true) {
    fields.push({
      key: 'featured',
      label: t`FEATURED`,
      value: <StatusBadge variant="success">{t`Yes`}</StatusBadge>
    })
  }
  if (admin.delisted === true) {
    fields.push({
      key: 'delisted',
      label: t`DELISTED`,
      value: <StatusBadge variant="warning">{t`Yes`}</StatusBadge>
    })
  }
  if (admin.malicious === true) {
    fields.push({
      key: 'malicious',
      label: t`MALICIOUS`,
      value: <StatusBadge variant="danger">{t`Yes`}</StatusBadge>
    })
  }
  if (typeof admin.admin_notes === 'string' && admin.admin_notes.trim() !== '') {
    fields.push({
      key: 'admin_notes',
      label: t`ADMIN NOTES`,
      value: admin.admin_notes
    })
  }
  return fields
}

const blockstreamAnnotationsPanel = (registry, t) => {
  const admin = registry && registry.admin
      , hasAdminRecord = !!registry && (admin == null || (typeof admin === 'object' && !Array.isArray(admin)))
      , fields = hasAdminRecord && admin ? getBlockstreamAnnotations(admin, t) : []

  return (
    <div className="table asset-annotations">
      <div className="table-header">
        <div className="table-header-icon-container"><ShieldIcon /></div>
        <h2 className="table-header-title">{t`Blockstream Annotations`}</h2>
      </div>
      {fields.length ? (
        <dl className="detail-grid">
          {fields.map(({ key, label, value }) =>
            <div className="detail-field" key={key}>
              <dt className="detail-field-label">{label}</dt>
              <dd className="detail-field-content">{value}</dd>
            </div>
          )}
        </dl>
      ) : (
        <p className="asset-annotations-empty">
          {hasAdminRecord
            ? t`Blockstream hasn't annotated this asset.`
            : t`Blockstream annotations are unavailable.`}
        </p>
      )}
    </div>
  )
}

const isBurnOutput = (vout, asset) => {
  const is_target_asset =
    vout.asset === asset.asset_id || vout.asset === asset.reissuance_token
  const scriptpubkey = vout.scriptpubkey || ''
  const scriptpubkey_asm = vout.scriptpubkey_asm || ''

  return is_target_asset && (
    vout.scriptpubkey_type === 'op_return' ||
    vout.scriptpubkey_type === 'provably_unspendable' ||
    scriptpubkey_asm.indexOf('OP_RETURN') === 0 ||
    scriptpubkey.toLowerCase().indexOf('6a') === 0
  )
}

const assetTransactionHeaders = (tx, asset, t) => {
  const headers = []
      , vins = tx.vin || []
      , vouts = tx.vout || []
      , issuances = vins
          .map(vin => vin.issuance)
          .filter(issuance => issuance && issuance.asset_id === asset.asset_id)

  if (!asset.issuance_txin) {
    if (vins.some(vin => vin.is_pegin)) {
      headers.push({ title: t`Peg In Transaction`, Icon: TxArrowsIcon })
    }
    if (vouts.some(vout => vout.pegout)) {
      headers.push({ title: t`Peg Out Transaction`, Icon: TxArrowsIcon })
    }
  } else {
    if (issuances.some(issuance => !issuance.is_reissuance)) {
      headers.push({
        title: t`Issuance Transaction`,
        tooltip: t`The transaction that created this asset and issued its initial supply.`,
        Icon: TxArrowsIcon
      })
    }
    if (issuances.some(issuance => issuance.is_reissuance)) {
      headers.push({
        title: t`Reissuance Transaction`,
        tooltip: t`A transaction that issued additional units of this asset using its reissuance token.`,
        Icon: TxArrowsIcon
      })
    }
  }

  if (vouts.some(vout => isBurnOutput(vout, asset))) {
    headers.push({
      title: t`Burn Transaction`,
      tooltip: t`A transaction that permanently destroyed units of this asset, reducing circulating supply.`,
      Icon: BurnIcon
    })
  }

  if (!headers.length) {
    headers.push({
      title: asset.issuance_txin ? t`Asset Transaction` : t`Peg Transaction`,
      Icon: TxArrowsIcon
    })
  }

  return headers
}

const pagingNav = (
  asset,
  last_seen_txid,
  est_curr_chain_seen_count,
  prev_paging_txids,
  next_paging_txids,
  prev_paging_est_count,
  t
) =>
  process.browser

  ? last_seen_txid != null &&
      <div
        className="load-more g-btn primary-btn font-btn-2"
        role="button"
        data-loadmoreTxsLastTxid={last_seen_txid}
        data-loadmoreTxsAsset={asset.asset_id}
      >
        {t`Load more`}
      </div>

  : [
      prev_paging_txids != null &&
        <a className="load-more" href={`asset/${asset.asset_id}?txids=${prev_paging_txids}&c=${prev_paging_est_count}`}>
          <div><img alt="" src={`${staticRoot}img/icons/arrow_left_blu.png`} /></div>
          <span>{t`Newer`}</span>
        </a>
    , next_paging_txids != null &&
        <a className="load-more" href={`asset/${asset.asset_id}?txids=${next_paging_txids}&c=${est_curr_chain_seen_count}`}>
          <span>{t`Older`}</span>
          <div><img alt="" src={`${staticRoot}img/icons/arrow_right_blu.png`} /></div>
        </a>
    ]
