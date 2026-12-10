ALTER TABLE public.users
ADD CHECK (trim(name) != '');

-- запрещает создавать юзеров с пустым именем