import React from 'react';
import {submissionUrl} from './submission-url.js';

export default function SubmissionLink({value,repository=false,children}){
 if(!value)return null;
 const href=submissionUrl(value,repository);
 return href?<a href={href} target="_blank" rel="noopener noreferrer">{children}</a>:<span className="blocked-submission-link">Ссылка не прошла проверку</span>;
}
