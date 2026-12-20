const credits = {
  author: 'https://twitter.com/shadcn',
  company: 'https://vercel.com/new?utm_source=shadcn_site&utm_medium=web&utm_campaign=docs_cta_deploy_now_callout',
  source: 'https://github.com/shadcn-ui/ui',
};

export default function App() {
  return (
    <footer className="footer-credits">
      <div className="footer-container">
        <div className="footer-row">
          <div className="credit-text">
            Built by{' '}
            <a href={credits.author} target="_blank" rel="noreferrer">shadcn</a>
            {' '}at{' '}
            <a href={credits.company} target="_blank" rel="noreferrer">Vercel</a>
            . The source code is available on{' '}
            <a href={credits.source} target="_blank" rel="noreferrer">GitHub</a>.
          </div>
        </div>
      </div>
    </footer>
  );
}
