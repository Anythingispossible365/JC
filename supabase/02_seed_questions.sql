-- Starter questions: 3 Maths (step by step) and 3 English (2026 Higher paper, Text 1).
-- Run after 01_schema.sql. Safe to run once; running again adds duplicates.
-- English: the passage itself is not stored here. The student reads Text 1 in the printed
-- paper (pages 1–2); the app only holds the questions and short references.

do $$
declare q bigint;
begin

-- ── Maths 1: equation with fractions ──
insert into questions(subject, level, topic, source, title, body, difficulty, est_seconds, parts) values
('Maths','Higher','Algebra','Sample question','Solve an equation with fractions',
 'Solve for x:  (2x − 1)/3 − (x + 2)/4 = 1', 3, 300,
 '[
  {"type":"mcq","prompt":"What should you do first?","options":["Clear the fractions","Expand the brackets","Collect like terms","Divide both sides"],"explain":"With fractions in the equation, clear them first so the rest is easier."},
  {"type":"input","prompt":"What should you multiply both sides by?","explain":"12 is the smallest number both 3 and 4 divide into."},
  {"type":"mcq","prompt":"What do you get?","options":["4(2x − 1) − 3(x + 2) = 12","4(2x − 1) − 3(x + 2) = 1","3(2x − 1) − 4(x + 2) = 12","4(2x − 1) + 3(x + 2) = 12"],"explain":"12 ÷ 3 = 4 and 12 ÷ 4 = 3. Remember to multiply the right side too: 1 × 12 = 12."},
  {"type":"mcq","prompt":"What next?","options":["Expand the brackets","Collect like terms","Divide both sides"],"explain":"The brackets must go before you can collect like terms."},
  {"type":"mcq","prompt":"What do you get?","options":["8x − 4 − 3x + 6 = 12","8x − 4 − 3x − 6 = 12","8x − 1 − 3x − 2 = 12","8x − 4 − 3x − 2 = 12"],"explain":"−3 × +2 = −6. Multiply every term inside the bracket."},
  {"type":"mcq","prompt":"What next?","options":["Collect like terms","Expand the brackets","Divide both sides"],"explain":"Put the x terms together and the numbers together."},
  {"type":"mcq","prompt":"What do you get?","options":["5x − 10 = 12","11x − 10 = 12","5x − 2 = 12","5x + 2 = 12"],"explain":"8x − 3x = 5x and −4 − 6 = −10."},
  {"type":"mcq","prompt":"What next?","options":["Add 10 to both sides","Subtract 10 from both sides","Divide both sides by 5"],"explain":"Undo the −10 by adding 10 to both sides."},
  {"type":"mcq","prompt":"What do you get?","options":["5x = 22","5x = 2","5x = −22"],"explain":"12 + 10 = 22."},
  {"type":"input","prompt":"Divide both sides by…","explain":"Divide by the number in front of x."},
  {"type":"input","prompt":"x = ?","explain":"22 ÷ 5 = 4.4. Check: (8.8 − 1)/3 − (4.4 + 2)/4 = 2.6 − 1.6 = 1 ✓"}
 ]') returning id into q;
insert into question_keys values
 (q,0,'Clear the fractions',4),(q,1,'12',4),(q,2,'4(2x − 1) − 3(x + 2) = 12',6),
 (q,3,'Expand the brackets',4),(q,4,'8x − 4 − 3x − 6 = 12',6),(q,5,'Collect like terms',4),
 (q,6,'5x − 10 = 12',6),(q,7,'Add 10 to both sides',4),(q,8,'5x = 22',6),(q,9,'5',4),(q,10,'22/5|4.4',8);

-- ── Maths 2: two-step equation ──
insert into questions(subject, level, topic, source, title, body, difficulty, est_seconds, parts) values
('Maths','Ordinary','Algebra','Sample question','Two-step equation','Solve for x:  2x + 5 = 17', 1, 90,
 '[
  {"type":"mcq","prompt":"What should you do first?","options":["Subtract 5 from both sides","Divide both sides by 2","Add 5 to both sides"],"explain":"Undo the +5 first, then the ×2."},
  {"type":"mcq","prompt":"What do you get?","options":["2x = 12","2x = 22","x = 12"],"explain":"17 − 5 = 12."},
  {"type":"input","prompt":"Divide both sides by…","explain":"x is multiplied by 2, so divide by 2."},
  {"type":"input","prompt":"x = ?","explain":"12 ÷ 2 = 6. Check: 2 × 6 + 5 = 17 ✓"}
 ]') returning id into q;
insert into question_keys values (q,0,'Subtract 5 from both sides',3),(q,1,'2x = 12',3),(q,2,'2',3),(q,3,'6',5);

-- ── Maths 3: area ──
insert into questions(subject, level, topic, source, title, body, difficulty, est_seconds, parts) values
('Maths','Ordinary','Area','Sample question','Area of a rectangle',
 'A rectangular garden is 12 m long and 7.5 m wide. Find its area.', 1, 90,
 '[
  {"type":"mcq","prompt":"Which formula do you need?","options":["Area = length × width","Area = 2(length + width)","Area = length + width","Area = ½ × length × width"],"explain":"2(l + w) is the perimeter, not the area."},
  {"type":"input","prompt":"Area in m² = ?","explain":"12 × 7.5 = 90 m²"}
 ]') returning id into q;
insert into question_keys values (q,0,'Area = length × width',3),(q,1,'90',5);

-- ── English 1: reading check, Text 1 ──
insert into questions(subject, level, topic, source, title, body, difficulty, est_seconds, parts) values
('English','Higher','Reading','2026 Higher · Text 1','Reading check: Text 1 (Manchester)',
 'Read TEXT 1 (“An Influential Place – My Unquenchable City”) on pages 1–2 of the 2026 paper, then answer.', 2, 240,
 '[
  {"type":"mcq","prompt":"Who opened Britain’s first public library in Manchester in 1852?","options":["Charles Dickens","Mrs Gaskell","Emmeline Pankhurst","Ernest Rutherford"],"explain":"Dickens opened it, believing in reading for working-class people."},
  {"type":"mcq","prompt":"What did the Chanel show in Manchester pay tribute to?","options":["The city’s textile history","Its football clubs","Its music scene","Its railways"],"explain":"It honoured the skill of those who wove and sewed cloth."},
  {"type":"mcq","prompt":"Why is there a statue of Abraham Lincoln near Albert Square?","options":["Factory workers refused to process slave-grown cotton","Lincoln visited the cotton mills","He opened the first passenger railway","He was born in Lancashire"],"explain":"It recognises the workers’ support for the abolitionist north."}
 ]') returning id into q;
insert into question_keys values
 (q,0,'Charles Dickens',3),(q,1,'The city’s textile history',3),(q,2,'Factory workers refused to process slave-grown cotton',3);

-- ── English 2: Question A(i) skills + typed paragraph ──
insert into questions(subject, level, topic, source, title, body, difficulty, est_seconds, parts) values
('English','Higher','Comprehension','2026 Higher · Text 1 · Q A(i)','What gives Manchester its “magic”?',
 'Q A(i): Based on your reading of TEXT 1, what are the most significant aspects of the city that give Manchester its “magic”? Develop three points, supporting them with reference to TEXT 1.', 3, 600,
 '[
  {"type":"mcq","prompt":"Find: which of these does the writer present as part of Manchester’s magic?","options":["Its people’s humour and friendliness","Its warm, sunny climate","Its quiet pace of life","Its cheap housing today"],"explain":"The writer praises the dry wit and cheerfulness of northern people."},
  {"type":"mcq","prompt":"Support: which detail best supports the point about humour?","options":["The woman at the station joking about the flowers","The Roman fortification in AD 79","The 99 cotton mills by 1830","Jodrell Bank observatory"],"explain":"A short anecdote is strong evidence for a point about people."},
  {"type":"mcq","prompt":"Develop: which sentence develops the point best?","options":["This humour, born of hard times and constant rain, makes strangers feel welcome, which is part of the city’s warmth and magic.","Manchester people are funny.","Coronation Street started in 1960 and is still on TV."],"explain":"A developed point explains WHY the evidence matters, not just what it says."},
  {"type":"typed","prompt":"Now write ONE developed paragraph on a different point (for example, Manchester being ‘all firsts’, or its fight for rights). Make the point, support it with reference to the text, and explain why it matters. Aim for 80–120 words."}
 ]') returning id into q;
insert into question_keys values
 (q,0,'Its people’s humour and friendliness',3),(q,1,'The woman at the station joking about the flowers',3),
 (q,2,'This humour, born of hard times and constant rain, makes strangers feel welcome, which is part of the city’s warmth and magic.',4),
 (q,3,null,30);

-- ── English 3: Question A(iii) style ──
insert into questions(subject, level, topic, source, title, body, difficulty, est_seconds, parts) values
('English','Higher','Style','2026 Higher · Text 1 · Q A(iii)','Features of the writer’s style',
 'Q A(iii): Aspects of the style of this passage make it thought-provoking and colourful. Identify the features below.', 3, 300,
 '[
  {"type":"mcq","prompt":"“How many bands can you name?” is an example of:","options":["A rhetorical question","A simile","An anecdote","A statistic"],"explain":"It is a question asked for effect, drawing the reader in."},
  {"type":"mcq","prompt":"The story of the woman at the railway station is an example of:","options":["An anecdote","A rhetorical question","A metaphor","A list"],"explain":"A short personal story used to make a point."},
  {"type":"mcq","prompt":"Naming The Hollies, The Smiths, Oasis and more is an example of:","options":["A list","Personification","Onomatopoeia","Parentheses"],"explain":"Lists pile up examples to impress the reader."},
  {"type":"mcq","prompt":"A city “that thinks a table is for dancing on” mainly makes the piece:","options":["Colourful","Thought-provoking"],"explain":"A vivid, playful image adds colour."},
  {"type":"mcq","prompt":"The closing question about whether ‘progress’ can be for the many mainly makes the piece:","options":["Thought-provoking","Colourful"],"explain":"It leaves the reader thinking about the AI revolution."},
  {"type":"typed","prompt":"Choose ONE feature above and write a short paragraph explaining how it makes the passage thought-provoking or colourful. Aim for 60–100 words."}
 ]') returning id into q;
insert into question_keys values
 (q,0,'A rhetorical question',3),(q,1,'An anecdote',3),(q,2,'A list',3),(q,3,'Colourful',3),(q,4,'Thought-provoking',3),(q,5,null,25);

end $$;
