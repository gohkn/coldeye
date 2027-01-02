"""
Command-line interface for the Cold Eye screener.

Usage:
    coldeye screen                          # screen default universe
    coldeye screen --tickers 1295.KL,1155.KL
    coldeye screen --config my_config.yaml
    coldeye screen --min-stars 5            # only show 5-star stocks
    coldeye info 1295.KL                    # detailed view of one stock
"""

from __future__ import annotations

import logging
import sys
from pathlib import Path

import click
import pandas as pd
from rich.console import Console
from rich.logging import RichHandler
from rich.table import Table

from coldeye import __version__
from coldeye.config import DEFAULT_TICKERS, ColdEyeConfig
from coldeye.screener import evaluate, fetch_metrics, screen, summarize

console = Console()


def _setup_logging(verbose: bool) -> None:
    level = logging.DEBUG if verbose else logging.INFO
    logging.basicConfig(
        level=level,
        format="%(message)s",
        handlers=[RichHandler(console=console, rich_tracebacks=True, show_time=False)],
    )


def _fmt_pct(v) -> str:
    return f"{v:.2%}" if pd.notna(v) else "—"


def _fmt_money(v, unit: str = "RM") -> str:
    if not pd.notna(v):
        return "—"
    if v >= 1e9:
        return f"{unit}{v/1e9:.2f}B"
    if v >= 1e6:
        return f"{unit}{v/1e6:.0f}M"
    return f"{unit}{v:,.0f}"


def _stars_str(n: int) -> str:
    return "⭐" * n + "·" * (5 - n)


def _render_winners(df: pd.DataFrame) -> None:
    if df.empty:
        console.print(
            "\n[bold yellow]⚠  No stocks met all criteria.[/bold yellow]\n"
            "Try relaxing thresholds (see [cyan]coldeye_full.csv[/cyan])."
        )
        return

    table = Table(
        title="\n[bold red]🌳 Cold Eye Five-Star Winners 五星级股票[/bold red]",
        title_style="bold",
        header_style="bold cyan",
        show_lines=False,
        expand=False,
    )
    table.add_column("Ticker", style="bold white")
    table.add_column("Name", style="green", overflow="ellipsis", max_width=30)
    table.add_column("⭐", justify="center")
    table.add_column("Price", justify="right")
    table.add_column("PER", justify="right")
    table.add_column("Yield", justify="right", style="yellow")
    table.add_column("Payout", justify="right")
    table.add_column("ROE", justify="right")
    table.add_column("D/E", justify="right")
    table.add_column("Mkt Cap", justify="right", style="blue")

    for _, row in df.iterrows():
        table.add_row(
            row["ticker"],
            str(row.get("name", "") or "")[:30],
            _stars_str(int(row["stars"])),
            f"{row['price']:.2f}" if pd.notna(row["price"]) else "—",
            f"{row['per']:.1f}" if pd.notna(row["per"]) else "—",
            _fmt_pct(row["dividend_yield"]),
            _fmt_pct(row["payout_ratio"]),
            _fmt_pct(row["roe"]),
            f"{row['debt_to_equity']:.2f}" if pd.notna(row["debt_to_equity"]) else "—",
            _fmt_money(row["market_cap"]),
        )

    console.print(table)


@click.group()
@click.version_option(__version__, prog_name="coldeye")
def cli() -> None:
    """
    冷眼五星级股票筛选器 — Cold Eye Five-Star Stocks Screener.

    Cold Eye Equation:  反向 + 成长 + 时间 = 财富
                        Contrarian + Growth + Time = Wealth
    """


@cli.command()
@click.option(
    "--tickers", "-t",
    help="Comma-separated list of `.KL` tickers (overrides default universe).",
)
@click.option(
    "--config", "-c",
    type=click.Path(exists=True, dir_okay=False, path_type=Path),
    help="YAML config file.",
)
@click.option(
    "--output-dir", "-o",
    type=click.Path(file_okay=False, path_type=Path),
    default=None,
    help="Where to write CSV outputs (default: ./data).",
)
@click.option(
    "--min-stars", default=4, show_default=True,
    help="Minimum stars to qualify as a winner.",
)
@click.option(
    "--no-valuation-filter", is_flag=True,
    help="Skip Cold Eye's valuation rules (PER/yield/payout).",
)
@click.option("-v", "--verbose", is_flag=True, help="Verbose logging.")
def screen_cmd(
    tickers: str | None,
    config: Path | None,
    output_dir: Path | None,
    min_stars: int,
    no_valuation_filter: bool,
    verbose: bool,
) -> None:
    """Run the screener and save results to CSV."""
    _setup_logging(verbose)

    cfg = ColdEyeConfig.from_yaml(config) if config else ColdEyeConfig.from_env()
    if output_dir:
        cfg = ColdEyeConfig(**{**cfg.__dict__, "output_dir": output_dir})

    ticker_list = (
        [t.strip() for t in tickers.split(",") if t.strip()]
        if tickers
        else cfg.tickers or DEFAULT_TICKERS
    )

    console.rule(f"[bold red]Cold Eye Screener — {len(ticker_list)} stocks")
    console.print(
        "[dim]反向 + 成长 + 时间 = 财富  (Contrarian + Growth + Time = Wealth)[/dim]\n"
    )

    df = screen(ticker_list, cfg)

    # Save outputs
    cfg.output_dir.mkdir(parents=True, exist_ok=True)
    full_path = cfg.output_dir / cfg.full_csv
    df.to_csv(full_path, index=False)
    console.print(f"\n[dim]Diagnostic CSV → {full_path}[/dim]")

    # Filter winners
    if no_valuation_filter:
        winners = df[df["stars"] >= min_stars].copy()
        winners = winners.sort_values(["stars"], ascending=False)
    else:
        winners = summarize(df, min_stars=min_stars)

    _render_winners(winners)

    if not winners.empty:
        winners_path = cfg.output_dir / cfg.winners_csv
        winners.to_csv(winners_path, index=False)
        console.print(f"\n[bold green]✓[/bold green] Winners CSV → {winners_path}")


# `screen` is a reserved click name when registering — use the alias
cli.add_command(screen_cmd, name="screen")


@cli.command()
@click.argument("ticker")
@click.option(
    "--config", "-c",
    type=click.Path(exists=True, dir_okay=False, path_type=Path),
)
def info(ticker: str, config: Path | None) -> None:
    """Show detailed Cold Eye scorecard for a single ticker (e.g. `1295.KL`)."""
    _setup_logging(False)
    cfg = ColdEyeConfig.from_yaml(config) if config else ColdEyeConfig.from_env()

    normalized = ticker.strip().upper()
    if not normalized.endswith(".KL"):
        normalized = f"{normalized}.KL"

    console.print(f"\n[bold cyan]Fetching {normalized}...[/bold cyan]")
    m = fetch_metrics(normalized)
    m = evaluate(m, cfg)

    if not m.name and m.price is None:
        console.print(f"[red]✗ Could not fetch data for {normalized}[/red]")
        sys.exit(1)

    console.rule(f"[bold red]{m.name or m.ticker} ({m.ticker})")

    # Identity
    info_tbl = Table(show_header=False, box=None, padding=(0, 2))
    info_tbl.add_column(style="dim")
    info_tbl.add_column()
    info_tbl.add_row("Sector", m.sector or "—")
    info_tbl.add_row("Price", f"RM {m.price:.2f}" if m.price is not None else "—")
    info_tbl.add_row("Market Cap", _fmt_money(m.market_cap))
    if m.data_period:
        info_tbl.add_row("Data Period", m.data_period)
    console.print(info_tbl)

    # Stars
    console.print(f"\n[bold]Cold Eye Star Rating: {_stars_str(m.stars)} ({m.stars}/5)[/bold]\n")

    is_fin_exempt = m.sector in ("Financial Services", "Real Estate")
    star4_desc = (
        f"⭐4 Financial Strength (D/E≤{cfg.max_debt_to_equity:g}, FCF exempt)"
        if is_fin_exempt
        else f"⭐4 Financial Strength (D/E≤{cfg.max_debt_to_equity:g}, FCF+)"
    )
    star_labels = {
        "star1_management": f"⭐1 Management (ROE ≥ {cfg.min_roe:.0%})",
        "star2_growth": f"⭐2 Growth (Rev ≥ {cfg.min_revenue_cagr:.0%} & EPS ≥ {cfg.min_eps_cagr:.0%})",
        "star3_stability": f"⭐3 Earnings Stability (≥{cfg.min_profitable_years}y +EPS)",
        "star4_financial_strength": star4_desc,
        "star5_scale": f"⭐5 Scale (MCap ≥ {_fmt_money(cfg.min_market_cap_myr)})",
    }
    star_tbl = Table(show_header=False, box=None, padding=(0, 2))
    star_tbl.add_column()
    star_tbl.add_column(justify="center")
    for key, label in star_labels.items():
        passed = m.star_breakdown.get(key, False)
        mark = "[green]✓[/green]" if passed else "[red]✗[/red]"
        star_tbl.add_row(label, mark)
    console.print(star_tbl)

    # Valuation
    status_badge = {
        "pass": "[green]PASS[/green]",
        "insufficient": "[yellow]INSUFFICIENT DATA[/yellow]",
    }.get(m.valuation_status, "[red]FAIL[/red]")
    console.print(f"\n[bold]Valuation Rules:[/bold] {status_badge}")
    val_tbl = Table(show_header=False, box=None, padding=(0, 2))
    val_tbl.add_column(style="dim")
    val_tbl.add_column()
    val_tbl.add_row("PER (本益比)", f"{m.per:.2f}" if m.per is not None else "—")
    val_tbl.add_row("Dividend Yield (周息率)", _fmt_pct(m.dividend_yield))
    val_tbl.add_row("Payout Ratio", _fmt_pct(m.payout_ratio))
    val_tbl.add_row("Price / NTA", f"{m.price_to_nta:.2f}x" if m.price_to_nta is not None else "—")
    val_tbl.add_row(
        "Dividend Streak",
        f"{m.dividend_streak_years} yrs" if m.dividend_streak_years is not None else "—",
    )
    val_tbl.add_row("5Y DPS CAGR", _fmt_pct(m.dps_cagr_5y))
    val_tbl.add_row("ROE", _fmt_pct(m.roe))
    val_tbl.add_row("Debt/Equity", f"{m.debt_to_equity:.2f}" if m.debt_to_equity is not None else "—")
    val_tbl.add_row(
        "Free Cash Flow",
        "Exempt (Fin/REIT)" if is_fin_exempt else _fmt_money(m.free_cash_flow),
    )
    val_tbl.add_row("Revenue CAGR", _fmt_pct(m.revenue_cagr))
    val_tbl.add_row("EPS CAGR", _fmt_pct(m.eps_cagr))
    val_tbl.add_row("Profitable Years", str(m.profitable_years))
    console.print(val_tbl)

    if m.data_warnings:
        console.print("\n[bold yellow]⚠ Data Warnings:[/bold yellow]")
        for w in m.data_warnings:
            console.print(f"  • {w}")


@cli.command()
def quotes() -> None:
    """Print Cold Eye's most famous quotes (for inspiration)."""
    quotes_list = [
        "反向 + 成长 + 时间 = 财富",
        "Contrarian + Growth + Time = Wealth",
        "",
        "「投资者把注意力集中在 EPS 上，永远错不了。」",
        "「价值是本，价格是末，多数人失败在舍本逐末。」",
        "「股票投资的第一个原则是『不亏本』。」",
        "「五星级股票如根深巨树，即使干旱，亦不枯死。」",
        "「股市赚钱不靠『炒』。」",
        "「越勤劳，做得越多，收获往往越少。」",
        "「领导人是否诚实可靠，永远是选股时首先要考虑的条件。」",
    ]
    console.print("\n[bold red]冷眼语录 — Cold Eye's Wisdom[/bold red]\n")
    for q in quotes_list:
        console.print(f"  [italic]{q}[/italic]")
    console.print()


@cli.command()
@click.option("--host", default="0.0.0.0", show_default=True, help="Bind host.")
@click.option("--port", default=8000, show_default=True, help="Bind port.")
@click.option(
    "--config", "-c",
    type=click.Path(exists=True, dir_okay=False, path_type=Path),
    help="YAML config file.",
)
@click.option(
    "--output-dir", "-o",
    type=click.Path(file_okay=False, path_type=Path),
    default=None,
    help="Where to read/write CSV outputs (default: ./data).",
)
def serve(host: str, port: int, config: Path | None, output_dir: Path | None) -> None:
    """Start the Cold Eye Screener HTTP API server for the web UI."""
    try:
        import uvicorn
    except ImportError:
        console.print(
            "[red]✗ Missing API dependencies.[/red] Install with: "
            "[cyan]pip install -e \".[api]\"[/cyan]"
        )
        sys.exit(1)

    from coldeye.api import create_app

    cfg = ColdEyeConfig.from_yaml(config) if config else ColdEyeConfig.from_env()
    if output_dir:
        cfg = ColdEyeConfig(**{**cfg.__dict__, "output_dir": output_dir})

    console.print(f"\n[bold cyan]Cold Eye API[/bold cyan] listening on http://{host}:{port}")
    uvicorn.run(create_app(cfg), host=host, port=port)


@cli.command(name="fetch-raw")
@click.option("--tickers", "-t", help="Comma-separated `.KL` tickers (defaults to 52-stock universe).")
@click.option("--out", type=click.Path(dir_okay=False, path_type=Path), default=None, help="Output raw JSON path.")
@click.option("--bootstrap-from-snapshot", type=click.Path(exists=True, dir_okay=False, path_type=Path), default=None, help="Bootstrap provenance raw JSON offline from an existing snapshot.")
def fetch_raw_cmd(
    tickers: str | None,
    out: Path | None,
    bootstrap_from_snapshot: Path | None,
) -> None:
    """Step 1 (Fetch): Pull untouched yfinance raw data with per-field provenance."""
    from coldeye.audit import bootstrap_raw_from_snapshot, fetch_raw_snapshot
    from coldeye.config import repo_root

    if bootstrap_from_snapshot:
        target = out or (repo_root() / "data" / "raw" / "2027-01-02.json")
        res = bootstrap_raw_from_snapshot(bootstrap_from_snapshot, target)
    else:
        t_list = [x.strip() for x in tickers.split(",") if x.strip()] if tickers else None
        res = fetch_raw_snapshot(tickers=t_list, out_path=out)
    console.print(f"[green]✓[/green] Raw provenance snapshot written → {res}")


@cli.command(name="audit")
@click.option("--raw", type=click.Path(exists=True, dir_okay=False, path_type=Path), default=None, help="Raw JSON snapshot (defaults to latest in data/raw/).")
@click.option("--out", type=click.Path(dir_okay=False, path_type=Path), default=None, help="Markdown audit report path.")
@click.option("--second-source", type=click.Path(exists=True, dir_okay=False, path_type=Path), default=None, help="Optional second-source cross-check JSON.")
@click.option("--check-code-integrity", is_flag=True, help="Verify Rule 9 (gate hash sync) and Rule 10 (zero seed check) cleanly for CI.")
@click.option("--strict", is_flag=True, help="Exit non-zero if any blocking rule (Rule 9/10) fails.")
def audit_cmd(
    raw: Path | None,
    out: Path | None,
    second_source: Path | None,
    check_code_integrity: bool,
    strict: bool,
) -> None:
    """Step 2 (Review): Run validation Rules 1–10 and write data/audit/YYYY-MM-DD.md."""
    from coldeye.audit import audit_snapshot, verify_gate_integrity, verify_seed_integrity
    from coldeye.config import repo_root

    if check_code_integrity:
        g_ok, g_issues = verify_gate_integrity()
        s_ok, s_issues = verify_seed_integrity()
        if not g_ok or not s_ok:
            for msg in [*g_issues, *s_issues]:
                console.print(f"[red]✗[/red] {msg}")
            sys.exit(1)
        console.print("[green]✓[/green] Gate config hash & Python/Frontend sync PASS; Portfolio zero-seed check PASS.")
        return

    raw_dir = repo_root() / "data" / "raw"
    raw_file = raw
    if raw_file is None:
        candidates = sorted(raw_dir.glob("*.json")) if raw_dir.exists() else []
        if not candidates:
            console.print(f"[red]✗ No raw snapshot JSON found in {raw_dir}. Run `coldeye fetch-raw` first.[/red]")
            sys.exit(1)
        raw_file = candidates[-1]

    res = audit_snapshot(raw_path=raw_file, second_source_path=second_source, report_out_path=out)
    console.print(f"[green]✓[/green] Audit report written → {res.report_path}")
    console.print("\n[bold]Deploy Checklist:[/bold]\n" + res.checklist_text)
    if strict and res.blocking_failed:
        console.print("\n[red]✗ Blocking audit rule failed (Rule 9 or Rule 10).[/red]")
        sys.exit(1)


@cli.command(name="publish")
@click.option("--raw", required=True, type=click.Path(exists=True, dir_okay=False, path_type=Path), help="Reviewed raw JSON file.")
@click.option("--audit", "audit_path", type=click.Path(exists=True, dir_okay=False, path_type=Path), default=None, help="Audit markdown report path.")
@click.option("--summary", default=None, help="Explicit changelog summary noting data/gate changes.")
@click.option("--strict-audit", is_flag=True, help="Block publishing if any Rule 1–8 flag remains unresolved.")
def publish_cmd(
    raw: Path,
    audit_path: Path | None,
    summary: str | None,
    strict_audit: bool,
) -> None:
    """Step 3 (Publish): Build coldeye_snapshot.json only from audited data + approved gates & overrides."""
    from coldeye.audit import publish_snapshot

    out_path, checklist = publish_snapshot(
        raw_path=raw,
        audit_report_path=audit_path,
        changelog_summary=summary,
        allow_flagged=not strict_audit,
    )
    console.print(f"[green]✓[/green] Published snapshot → {out_path}")
    console.print("\n[bold]Deploy Checklist:[/bold]\n" + checklist)


@cli.command(name="news")
@click.option("--tickers", "-t", default=None, help="Comma-separated `.KL` tickers (defaults to universe + watchlist).")
@click.option("--limit", default=6, show_default=True, type=int, help="Max articles per stock.")
@click.option("--export", is_flag=True, help="Export static coldeye-web/public/data/coldeye_news.json.")
@click.option("--out", type=click.Path(dir_okay=False, path_type=Path), default=None, help="Custom output JSON path.")
def news_cmd(
    tickers: str | None,
    limit: int,
    export: bool,
    out: Path | None,
) -> None:
    """Consolidate Bursa Malaysia stock news from Yahoo Finance & Google News MY RSS."""
    from coldeye.news import export_news_snapshot, fetch_consolidated_news

    t_list = [x.strip() for x in tickers.split(",") if x.strip()] if tickers else None
    if export or out is not None:
        out_path = export_news_snapshot(out_path=out, tickers=t_list, limit_per_ticker=limit)
        console.print(f"[green]✓[/green] Consolidated news snapshot written → {out_path}")
        return

    payload = fetch_consolidated_news(tickers=t_list, limit_per_ticker=limit)
    console.print(f"[bold cyan]Consolidated News[/bold cyan] · {payload['article_count']} article(s) across {payload['ticker_count']} ticker(s)")
    for t, block in payload["tickers"].items():
        console.print(f"\n[bold]{t}[/bold] — {block['name']} ({len(block['items'])} items)")
        for art in block["items"][:3]:
            console.print(f"  • [{art['publisher']}] {art['title']}")


def main() -> None:
    """Entrypoint for `coldeye` console script."""
    cli()


if __name__ == "__main__":
    main()
