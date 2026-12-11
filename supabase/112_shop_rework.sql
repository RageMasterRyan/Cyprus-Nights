-- 112: everyday tier reworked (clay -> seaglass, copper -> chalk), old Infinity look renamed Chromaflair,
-- new Infinity (black hole) at the top. Nobody owned the changed items.
do $mig$
declare f text;
begin
  f := pg_get_functiondef('public._style_catalog()'::regprocedure);
  f := replace(f, $a$('name:clay',20)$a$, $a$('name:seaglass',20)$a$);
  f := replace(f, $a$('name:copper',30)$a$, $a$('name:chalk',30)$a$);
  f := replace(f, $a$('frame:clay',25)$a$, $a$('frame:seaglass',25)$a$);
  f := replace(f, $a$('frame:copper',40)$a$, $a$('frame:chalk',40)$a$);
  f := replace(f, $a$('name:infinity',7000)$a$, $a$('name:chroma',7000), ('name:infinity',9000)$a$);
  f := replace(f, $a$('frame:infinity',8750)$a$, $a$('frame:chroma',8750), ('frame:infinity',11250)$a$);
  if position('frame:chroma' in f) = 0 or position('name:chalk' in f) = 0 then raise exception '_style_catalog edit did not apply'; end if;
  execute f;
end $mig$;
