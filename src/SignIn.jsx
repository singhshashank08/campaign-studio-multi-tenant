import React, {useState} from 'react';

export default function SignIn(){
  const [visible,setVisible]=useState(false);
  return <main className="entry">
    <div className="entry-art">
      <div className="brand-sign"><img className="brand-symbol" src="/studio-logo.svg" width="48" height="48" alt="" /><span>Campaign Studio<small>GROWTH OPERATIONS</small></span></div>
      <div className="entry-copy"><p>CAMPAIGN STUDIO</p><h1>Every campaign,<br/>in sync.</h1><div>Plan launches, align your team, and see what lands.</div></div>
      <div className="art-grid" aria-hidden="true">
        {Array.from({length:35},(_,i)=><div key={i} className={'art-square art-'+i} style={{'--delay':i%7}} />)}
        <div className="art-float float-one"><i /> Launch approved</div>
        <div className="art-float float-two"><i /> Campaign scheduled</div>
        <div className="art-float float-three"><i /> Results ready</div>
      </div>
      <div className="entry-caption">MY FLOW+ <span>•</span> JAMAICA / CARIBBEAN GROWTH</div>
    </div>
    <div className="entry-panel">
      <form id="loginForm" className="entry-form">
        <span className="entry-kicker">TEAM WORKSPACE</span>
        <h2>Welcome back</h2>
        <p>Sign in with your team account.</p>
        <label htmlFor="email">Work email</label>
        <input type="email" id="email" autoComplete="username" placeholder="you@company.com" required />
        <label htmlFor="password">Password</label>
        <div className="password-control">
          <input type={visible?'text':'password'} id="password" autoComplete="current-password" placeholder="Enter your password" required />
          <button type="button" onClick={()=>setVisible(!visible)} aria-label={visible?'Hide password':'Show password'}>{visible?'Hide':'Show'}</button>
        </div>
        <button type="submit" className="entry-submit" id="signIn" disabled>Sign in <span aria-hidden="true">↗</span></button>
        <p id="loginError" role="status">Connecting to the workspace…</p>
      </form>
      <footer>Team accounts · Automatic sign-out after 30 minutes idle</footer>
    </div>
  </main>;
}
