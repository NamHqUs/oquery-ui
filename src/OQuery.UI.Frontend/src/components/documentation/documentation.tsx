import { useEffect } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import Icon from "../shared/icon/icon";
import { DOC_BASE_PATH, docPagePath } from "./doc-paths";
import {
  DEFAULT_DOC_PAGE_ID,
  docGroups,
  docNeighbours,
  docPages,
  findDocPage,
} from "./doc-pages";
import "./documentation.css";

export default function Documentation() {
  const { pageId = DEFAULT_DOC_PAGE_ID } = useParams();
  const page = findDocPage(pageId);

  // Each page is its own document, so a page change starts at the top instead of keeping the previous scroll position.
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [pageId]);

  if (!page) return <Navigate to={DOC_BASE_PATH} replace />;

  const { previous, next } = docNeighbours(page.id);
  const groupLabel = docGroups.find((group) => group.id === page.group)?.label ?? "";
  const position = docPages.indexOf(page) + 1;
  const Content = page.Content;

  return (
    <div className="doc-page">
      <aside className="doc-nav" aria-label="Documentation navigation">
        <div className="doc-nav-brand">
          <span className="doc-nav-icon"><Icon name="file-text" size={15} /></span>
          <div>
            <small>OQUERY STUDIO</small>
            <strong>Documentation</strong>
          </div>
        </div>
        {docGroups.map((group) => (
          <div className="doc-nav-group" key={group.id}>
            <span className="doc-nav-label">{group.label}</span>
            {docPages
              .filter((item) => item.group === group.id)
              .map((item) => {
                const isActive = item.id === page.id;
                return (
                  <Link
                    key={item.id}
                    to={docPagePath(item.id)}
                    className={isActive ? "active" : undefined}
                    aria-current={isActive ? "page" : undefined}
                  >
                    {item.title}
                  </Link>
                );
              })}
          </div>
        ))}
      </aside>

      <article className="doc-article">
        <header className="doc-page-head">
          <span className="doc-kicker">{groupLabel} · {position} of {docPages.length}</span>
          <h1>{page.title}</h1>
          <p>{page.summary}</p>
        </header>

        <div className="doc-body">
          <Content />
        </div>

        <nav className="doc-pager" aria-label="Previous and next page">
          {previous ? (
            <Link to={docPagePath(previous.id)} className="doc-pager-link prev">
              <span>Previous</span>
              <strong>{previous.title}</strong>
            </Link>
          ) : <span />}
          {next ? (
            <Link to={docPagePath(next.id)} className="doc-pager-link next">
              <span>Next</span>
              <strong>{next.title}</strong>
            </Link>
          ) : <span />}
        </nav>
      </article>
    </div>
  );
}
