ALTER TABLE user_profiles
 ADD COLUMN avatar_data bytea,
 ADD COLUMN avatar_mime text CHECK(avatar_mime IN ('image/jpeg','image/png','image/webp')),
 ADD CONSTRAINT avatar_pair CHECK ((avatar_data IS NULL) = (avatar_mime IS NULL)),
 ADD CONSTRAINT avatar_size CHECK (octet_length(avatar_data)<=2097152);

INSERT INTO skills(name) VALUES
 ('JavaScript'),('TypeScript'),('HTML'),('CSS'),('Vue'),('Angular'),('Next.js'),('Node.js'),
 ('Java'),('Kotlin'),('Swift'),('Go'),('Rust'),('C'),('C++'),('C#'),('Dart'),('Flutter'),
 ('FastAPI'),('Django'),('Flask'),('Spring Boot'),('ASP.NET'),('REST API'),('GraphQL'),
 ('MongoDB'),('Redis'),('Elasticsearch'),('MySQL'),('SQLite'),('RabbitMQ'),('Kafka'),
 ('Git'),('Linux'),('Kubernetes'),('CI/CD'),('Yandex Cloud'),('AWS'),('Terraform'),
 ('NumPy'),('Pandas'),('scikit-learn'),('PyTorch'),('TensorFlow'),('LLM'),('RAG'),('NLP'),
 ('Computer Vision'),('MLOps'),('Data Engineering'),('Apache Airflow'),('Spark'),
 ('Figma'),('UX/UI'),('Web Design'),('Motion Design'),('Accessibility'),
 ('pytest'),('Playwright'),('Selenium'),('Unit Testing'),('OWASP'),('CTF'),
 ('Scrum'),('Agile'),('Product Management'),('System Design'),('Technical Writing')
ON CONFLICT(name) DO NOTHING;
